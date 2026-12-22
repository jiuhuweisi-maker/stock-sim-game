import {
  formatPrice,
  type DailyBar,
  type HistoryRangePreset,
  type IndicatorResult,
  type Timeframe,
} from './types';

function getIsoWeekKey(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  // 按周一作为一周起点计算所属自然周键
  const day = d.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diffToMonday);
  return d.toISOString().slice(0, 10);
}

function getMonthKey(isoDate: string): string {
  return isoDate.slice(0, 7);
}

/**
 * 将日 K 聚合为周 K / 月 K。
 * 注意：回放时调用方必须只传入截至 viewIndex 的已揭晓日线，绝不提前泄露未来价格。
 */
export function aggregateOhlc(dailyBars: DailyBar[], timeframe: Timeframe): DailyBar[] {
  if (dailyBars.length === 0) return [];
  if (timeframe === '1D') {
    return dailyBars.map((b) => ({ ...b }));
  }

  const keyFn = timeframe === '1W' ? getIsoWeekKey : getMonthKey;
  const result: DailyBar[] = [];
  let currentKey = '';
  let bucket: DailyBar | null = null;
  let hasAnyVol = false;
  let volSum = 0;

  const flush = () => {
    if (!bucket) return;
    result.push({
      ...bucket,
      volume: hasAnyVol ? volSum : null,
    });
  };

  for (const bar of dailyBars) {
    const key = keyFn(bar.date);
    const barHasVol = typeof bar.volume === 'number' && Number.isFinite(bar.volume);
    if (key !== currentKey) {
      flush();
      currentKey = key;
      bucket = {
        date: bar.date,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: null,
      };
      hasAnyVol = barHasVol;
      volSum = barHasVol ? (bar.volume as number) : 0;
    } else if (bucket) {
      // 保留该周期内最新交易日作为展示日期
      bucket.date = bar.date;
      bucket.high = Math.max(bucket.high, bar.high);
      bucket.low = Math.min(bucket.low, bar.low);
      bucket.close = bar.close;
      if (barHasVol) {
        hasAnyVol = true;
        volSum += bar.volume as number;
      }
    }
  }
  flush();
  return result;
}

/**
 * 按范围预设或自定义起止日期过滤可见日线（不凭空创建数据）。
 * - 30d/90d/180d/365d/600d：明确按最近 N 个交易日切片
 * - ytd：按最新可见日期所属自然年（1月1日至今）过滤
 * - all：返回完整可见数据
 * - custom：按起止自然日过滤
 */
export function filterBarsByRange(
  bars: DailyBar[],
  range: HistoryRangePreset,
  customStart?: string,
  customEnd?: string
): DailyBar[] {
  if (bars.length === 0 || range === 'all') return bars;

  if (range === 'ytd') {
    const latestYear = bars[bars.length - 1].date.slice(0, 4);
    const startOfYear = `${latestYear}-01-01`;
    return bars.filter((b) => b.date >= startOfYear);
  }

  if (range === 'custom') {
    return bars.filter((b) => {
      if (customStart && b.date < customStart) return false;
      if (customEnd && b.date > customEnd) return false;
      return true;
    });
  }

  const countMap: Record<'30d' | '90d' | '180d' | '365d' | '600d', number> = {
    '30d': 30,
    '90d': 90,
    '180d': 180,
    '365d': 365,
    '600d': 600,
  };
  const limit = countMap[range];
  return bars.length <= limit ? bars : bars.slice(bars.length - limit);
}

export interface RangeStats {
  startDate: string;
  endDate: string;
  barCount: number;
  high: number;
  low: number;
  amplitudePct: number;
  changePct: number;
}

export function computeRangeStats(bars: DailyBar[]): RangeStats | null {
  if (bars.length === 0) return null;
  let high = -Infinity;
  let low = Infinity;
  for (const b of bars) {
    high = Math.max(high, b.high);
    low = Math.min(low, b.low);
  }
  const firstClose = bars[0].close;
  const lastClose = bars[bars.length - 1].close;
  return {
    startDate: bars[0].date,
    endDate: bars[bars.length - 1].date,
    barCount: bars.length,
    high,
    low,
    amplitudePct: low > 0 ? ((high - low) / low) * 100 : 0,
    changePct: firstClose > 0 ? ((lastClose - firstClose) / firstClose) * 100 : 0,
  };
}

function calcSma(closes: number[], period: number): number | null {
  if (closes.length < period) return null;
  let sum = 0;
  for (let i = closes.length - period; i < closes.length; i += 1) {
    sum += closes[i];
  }
  return sum / period;
}

function calcRsi(closes: number[], period = 14): number | null {
  if (closes.length < period + 1) return null;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - period; i < closes.length; i += 1) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) gains += diff;
    else losses -= diff;
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function calcAtr(bars: DailyBar[], period = 14): number | null {
  if (bars.length < period + 1) return null;
  let sum = 0;
  for (let i = bars.length - period; i < bars.length; i += 1) {
    const cur = bars[i];
    const prevClose = bars[i - 1].close;
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prevClose),
      Math.abs(cur.low - prevClose)
    );
    sum += tr;
  }
  return sum / period;
}

/**
 * 计算技术指标：仅根据当前可用/已揭晓的 K 线计算，
 * 样本不足时诚实返回 status: 'insufficient' 与明确说明，绝不造假值。
 */
export function computeTechnicalIndicators(
  bars: DailyBar[],
  precision = 2
): IndicatorResult[] {
  const closes = bars.map((b) => b.close);

  const ma5 = calcSma(closes, 5);
  const ma10 = calcSma(closes, 10);
  const ma20 = calcSma(closes, 20);
  const rsi14 = calcRsi(closes, 14);
  const atr14 = calcAtr(bars, 14);

  return [
    ma5 !== null
      ? { id: 'ma5', label: 'MA 5', status: 'ready', value: formatPrice(ma5, precision), note: '近 5 根收盘均价' }
      : { id: 'ma5', label: 'MA 5', status: 'insufficient', reason: '数据不足（需至少 5 根）' },
    ma10 !== null
      ? { id: 'ma10', label: 'MA 10', status: 'ready', value: formatPrice(ma10, precision), note: '近 10 根收盘均价' }
      : { id: 'ma10', label: 'MA 10', status: 'insufficient', reason: '数据不足（需至少 10 根）' },
    ma20 !== null
      ? { id: 'ma20', label: 'MA 20', status: 'ready', value: formatPrice(ma20, precision), note: '近 20 根收盘均价' }
      : { id: 'ma20', label: 'MA 20', status: 'insufficient', reason: '数据不足（需至少 20 根）' },
    rsi14 !== null
      ? { id: 'rsi14', label: 'RSI 14', status: 'ready', value: rsi14.toFixed(1), note: '14 根强弱参考' }
      : { id: 'rsi14', label: 'RSI 14', status: 'insufficient', reason: '数据不足（需至少 15 根）' },
    atr14 !== null
      ? { id: 'atr14', label: 'ATR 14', status: 'ready', value: formatPrice(atr14, precision), note: '14 根平均波幅' }
      : { id: 'atr14', label: 'ATR 14', status: 'insufficient', reason: '数据不足（需至少 15 根）' },
  ];
}
