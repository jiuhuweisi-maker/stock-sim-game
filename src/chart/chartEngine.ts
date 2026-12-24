import { formatPrice, type DailyBar, type InfiniteSimEvent, type TradeRecord } from '../engine/types';

export type ChartDisplayMode = 'candles' | 'line';

export interface PlotBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
  volumeTop: number;
  volumeBottom: number;
}

export function getPlotBox(width: number, height: number, showVolume: boolean): PlotBox {
  const left = width < 480 ? 52 : 66;
  const right = Math.max(left + 1, width - 16);
  const top = 18;
  const bottom = showVolume
    ? Math.max(top + 1, height * 0.72)
    : Math.max(top + 1, height - 28);
  return {
    left,
    right,
    top,
    bottom,
    volumeTop: bottom + 14,
    volumeBottom: showVolume ? Math.max(bottom + 24, height - 26) : bottom,
  };
}

export function formatCompactVolume(vol: number): string {
  if (vol >= 100000000) return `${(vol / 100000000).toFixed(2)}亿`;
  if (vol >= 10000) return `${(vol / 10000).toFixed(1)}万`;
  return String(Math.round(vol));
}

export function drawCandlestickChart(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  params: {
    bars: DailyBar[];
    precision: number;
    mode: ChartDisplayMode;
    showVolume: boolean;
    hoverIndex: number | null;
    avgCost?: number;
    trades: TradeRecord[];
    events: InfiniteSimEvent[];
  }
) {
  const { bars, precision, mode, showVolume, hoverIndex, avgCost, trades, events } = params;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#0d171f';
  ctx.fillRect(0, 0, width, height);

  if (bars.length === 0) return;

  const { left, right, top, bottom, volumeTop, volumeBottom } = getPlotBox(
    width,
    height,
    showVolume
  );
  const span = right - left;
  const count = bars.length;

  let rawHigh = -Infinity;
  let rawLow = Infinity;
  let maxVol = 1;
  for (const b of bars) {
    rawHigh = Math.max(rawHigh, mode === 'candles' ? b.high : b.close);
    rawLow = Math.min(rawLow, mode === 'candles' ? b.low : b.close);
    if (showVolume && typeof b.volume === 'number' && Number.isFinite(b.volume)) {
      maxVol = Math.max(maxVol, b.volume);
    }
  }
  if (avgCost && avgCost > 0) {
    rawHigh = Math.max(rawHigh, avgCost);
    rawLow = Math.min(rawLow, avgCost);
  }
  const margin = (rawHigh - rawLow) * 0.1 || Math.max(rawHigh * 0.03, 0.5);
  const maxVal = rawHigh + margin;
  const minVal = Math.max(0.01, rawLow - margin);

  const xAt = (idx: number) => left + ((idx + 0.5) / Math.max(1, count)) * span;
  const yAt = (val: number) => bottom - ((val - minVal) / (maxVal - minVal || 1)) * (bottom - top);
  const stepWidth = span / Math.max(1, count);
  const barW = Math.min(14, Math.max(1.8, stepWidth * 0.62));

  const seg = (x1: number, y1: number, x2: number, y2: number, color: string, lineWidth = 1) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };

  // Y 轴网格与刻度
  ctx.font = '11px "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#8fa6b8';
  for (let i = 0; i <= 4; i += 1) {
    const val = maxVal - ((maxVal - minVal) * i) / 4;
    const y = yAt(val);
    seg(left, y, right, y, 'rgba(148, 175, 204, 0.12)');
    ctx.fillText(formatPrice(val, precision), left - 8, y);
  }

  // 成交量底线与柱状图（仅数据源提供成交量时渲染）
  if (showVolume) {
    seg(left, volumeBottom, right, volumeBottom, 'rgba(148, 175, 204, 0.18)');
    ctx.textAlign = 'right';
    ctx.fillStyle = '#7c93a3';
    ctx.fillText('量', left - 8, volumeTop + 8);
    for (let i = 0; i < count; i += 1) {
      const b = bars[i];
      if (typeof b.volume !== 'number' || !Number.isFinite(b.volume)) continue;
      const barColor = b.close >= b.open ? '#fb617e' : '#58d6ae';
      const h = (b.volume / maxVol) * Math.max(0, volumeBottom - volumeTop);
      ctx.fillStyle = barColor;
      ctx.globalAlpha = 0.36;
      ctx.fillRect(xAt(i) - barW / 2, volumeBottom - h, barW, Math.max(1, h));
      ctx.globalAlpha = 1;
    }
  }

  // 持仓均价虚线
  if (avgCost && avgCost > 0) {
    const cy = yAt(avgCost);
    ctx.save();
    ctx.setLineDash([5, 4]);
    seg(left, cy, right, cy, 'rgba(56, 189, 248, 0.78)', 1.2);
    ctx.restore();
    const label = `成本 ${formatPrice(avgCost, precision)}`;
    ctx.font = '10px "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
    const tw = ctx.measureText(label).width + 10;
    const tx = right - tw - 2;
    const ty = Math.max(top + 2, Math.min(bottom - 18, cy - 17));
    ctx.fillStyle = 'rgba(14, 165, 233, 0.18)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(tx, ty, tw, 16, 4);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText(label, tx + 5, ty + 8);
    ctx.font = '11px "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
  }

  // K 线蜡烛图 或 收盘价折线面积图
  if (mode === 'candles') {
    for (let i = 0; i < count; i += 1) {
      const b = bars[i];
      const cx = xAt(i);
      const isUp = b.close >= b.open;
      const color = isUp ? '#fb617e' : '#58d6ae';
      seg(cx, yAt(b.high), cx, yAt(b.low), color, count > 180 ? 1 : 1.2);
      const bodyTop = Math.min(yAt(b.open), yAt(b.close));
      const bodyH = Math.max(1.2, Math.abs(yAt(b.close) - yAt(b.open)));
      ctx.fillStyle = color;
      ctx.fillRect(cx - barW / 2, bodyTop, barW, bodyH);
    }
  } else {
    const first = bars[0].close;
    const last = bars[count - 1].close;
    const lineColor = last >= first ? '#fb617e' : '#58d6ae';
    const grad = ctx.createLinearGradient(0, top, 0, bottom);
    if (last >= first) {
      grad.addColorStop(0, 'rgba(251, 97, 126, 0.24)');
      grad.addColorStop(1, 'rgba(251, 97, 126, 0)');
    } else {
      grad.addColorStop(0, 'rgba(88, 214, 174, 0.24)');
      grad.addColorStop(1, 'rgba(88, 214, 174, 0)');
    }
    ctx.beginPath();
    ctx.moveTo(xAt(0), yAt(bars[0].close));
    for (let i = 1; i < count; i += 1) {
      ctx.lineTo(xAt(i), yAt(bars[i].close));
    }
    ctx.lineTo(xAt(count - 1), bottom);
    ctx.lineTo(xAt(0), bottom);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = count > 240 ? 1.5 : 2;
    ctx.lineJoin = 'round';
    ctx.moveTo(xAt(0), yAt(bars[0].close));
    for (let i = 1; i < count; i += 1) {
      ctx.lineTo(xAt(i), yAt(bars[i].close));
    }
    ctx.stroke();

    const ex = xAt(count - 1);
    const ey = yAt(last);
    ctx.fillStyle = lineColor;
    ctx.beginPath();
    ctx.arc(ex, ey, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0d171f';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // 构建日期 -> 柱索引映射，支持周/月 K 聚合后正确落点标记
  const findBarIndexByDate = (date: string): number => {
    for (let i = 0; i < count; i += 1) {
      if (bars[i].date >= date) return i;
    }
    return count - 1;
  };

  // 已揭晓事件标记（仅无限模拟存在事件）
  const firstVisibleDate = bars[0].date;
  const lastVisibleDate = bars[count - 1].date;
  for (const evt of events) {
    if (evt.phase !== 'revealed') continue;
    if (evt.date < firstVisibleDate || evt.date > lastVisibleDate) continue;
    const idx = findBarIndexByDate(evt.date);
    const ex = xAt(idx);
    const ey = Math.max(top + 10, yAt(bars[idx].high) - 13);
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(-3.8, -3.8, 7.6, 7.6);
    ctx.strokeStyle = '#0d171f';
    ctx.lineWidth = 1;
    ctx.strokeRect(-3.8, -3.8, 7.6, 7.6);
    ctx.restore();
  }

  // 买卖点标注
  const marks = new Map<number, { buy: boolean; sell: boolean }>();
  for (const tr of trades) {
    if (tr.date < firstVisibleDate || tr.date > lastVisibleDate) continue;
    const idx = findBarIndexByDate(tr.date);
    const cur = marks.get(idx) ?? { buy: false, sell: false };
    if (tr.side === 'buy') cur.buy = true;
    else cur.sell = true;
    marks.set(idx, cur);
  }
  ctx.font = 'bold 9px "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [idx, m] of marks.entries()) {
    const mx = xAt(idx);
    if (m.buy) {
      const my = Math.min(bottom - 9, yAt(bars[idx].low) + 12);
      ctx.fillStyle = '#fb617e';
      ctx.beginPath();
      ctx.arc(mx, my, 7.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0d171f';
      ctx.fillText('B', mx, my + 0.5);
    }
    if (m.sell) {
      const my = Math.max(top + 9, yAt(bars[idx].high) - 12);
      ctx.fillStyle = '#58d6ae';
      ctx.beginPath();
      ctx.arc(mx, my, 7.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0d171f';
      ctx.fillText('S', mx, my + 0.5);
    }
  }

  // X 轴日期刻度
  ctx.font = '10.5px "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillStyle = '#8fa6b8';
  const tickCount = Math.min(Math.max(2, Math.floor(span / 108)), count);
  for (let i = 0; i < tickCount; i += 1) {
    const frac = tickCount === 1 ? 0 : i / (tickCount - 1);
    const idx = Math.round(frac * (count - 1));
    ctx.textAlign = i === 0 ? 'left' : i === tickCount - 1 ? 'right' : 'center';
    const label = count > 240 ? bars[idx].date.slice(0, 7) : bars[idx].date.slice(5);
    ctx.fillText(label, left + frac * span, height - 12);
  }

  // 十字准线与 Y/X 轴实时胶囊
  if (hoverIndex !== null && hoverIndex >= 0 && hoverIndex < count) {
    const targetBar = bars[hoverIndex];
    const hx = xAt(hoverIndex);
    const hy = yAt(targetBar.close);
    ctx.save();
    ctx.setLineDash([4, 4]);
    seg(hx, top, hx, showVolume ? volumeBottom : bottom, 'rgba(226, 232, 240, 0.54)', 1);
    seg(left, hy, right, hy, 'rgba(226, 232, 240, 0.36)', 1);
    ctx.restore();

    // 交点高光圆点
    ctx.fillStyle = '#0d171f';
    ctx.beginPath();
    ctx.arc(hx, hy, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(hx, hy, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // Y 轴价格胶囊
    const priceText = formatPrice(targetBar.close, precision);
    ctx.font = '600 10.5px "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
    const pPadX = 6;
    const pW = Math.min(left - 4, ctx.measureText(priceText).width + pPadX * 2);
    const pH = 18;
    const pX = Math.max(2, left - pW - 2);
    const pY = Math.max(top, Math.min(bottom - pH, hy - pH / 2));
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(pX, pY, pW, pH, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(priceText, pX + pW / 2, pY + pH / 2 + 0.5);

    // X 轴日期胶囊
    const dateText = targetBar.date;
    const dPadX = 7;
    const dW = ctx.measureText(dateText).width + dPadX * 2;
    const dH = 18;
    const dX = Math.max(left, Math.min(right - dW, hx - dW / 2));
    const dY = height - dH - 3;
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(dX, dY, dW, dH, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(dateText, dX + dW / 2, dY + dH / 2 + 0.5);
  }
}

export function drawEquityLineChart(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  points: { dayIndex: number; returnPct: number; date: string }[]
) {
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#0d171f';
  ctx.fillRect(0, 0, width, height);
  if (points.length === 0) return;

  const left = 52;
  const right = Math.max(left + 1, width - 16);
  const top = 20;
  const bottom = Math.max(top + 1, height - 26);
  const span = right - left;

  let maxVal = 2;
  let minVal = -2;
  for (const p of points) {
    maxVal = Math.max(maxVal, p.returnPct, 0);
    minVal = Math.min(minVal, p.returnPct, 0);
  }
  const pad = Math.max(1, (maxVal - minVal) * 0.18);
  maxVal += pad;
  minVal -= pad;

  const xAt = (idx: number) =>
    points.length <= 1 ? left + span / 2 : left + (idx / (points.length - 1)) * span;
  const yAt = (v: number) => bottom - ((v - minVal) / (maxVal - minVal || 1)) * (bottom - top);

  ctx.font = '10.5px "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 4; i += 1) {
    const val = maxVal - ((maxVal - minVal) * i) / 4;
    const y = yAt(val);
    ctx.strokeStyle =
      Math.abs(val) < 0.05 ? 'rgba(148, 175, 204, 0.32)' : 'rgba(148, 175, 204, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.fillStyle = '#8fa6b8';
    ctx.fillText(`${val >= 0 ? '+' : ''}${val.toFixed(1)}%`, left - 7, y);
  }

  const latestRet = points[points.length - 1].returnPct;
  const color = latestRet >= 0 ? '#fb617e' : '#58d6ae';
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.lineJoin = 'round';
  ctx.moveTo(xAt(0), yAt(points[0].returnPct));
  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(xAt(i), yAt(points[i].returnPct));
  }
  ctx.stroke();

  const ex = xAt(points.length - 1);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(ex, yAt(latestRet), 3.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#8fa6b8';
  ctx.textAlign = 'left';
  ctx.fillText(points[0].date || `第 ${points[0].dayIndex + 1} 日`, left, height - 11);
  ctx.textAlign = 'right';
  ctx.fillText(
    points[points.length - 1].date || `第 ${points[points.length - 1].dayIndex + 1} 日`,
    right,
    height - 11
  );
}
