import { useEffect, useMemo, useState, useRef } from 'react';
import {
  CandlestickChart,
  LineChart,
  Play,
  Pause,
  RotateCcw,
  StepForward,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  GitBranch,
  History,
  AlertTriangle,
} from 'lucide-react';
import {
  drawCandlestickChart,
  formatCompactVolume,
  getPlotBox,
  type ChartDisplayMode,
} from './chartEngine';
import {
  aggregateOhlc,
  computeRangeStats,
  computeTechnicalIndicators,
  filterBarsByRange,
} from '../engine/ohlc';
import {
  currencySymbol,
  formatPrice,
  SIM_THEME_WARNING_TEXT,
  type HistoryRangePreset,
  type SessionState,
  type StockIdentity,
  type Timeframe,
} from '../engine/types';

export type AutoPlaySpeed = 3000 | 1500 | 1000 | 500 | 250;

interface StockChartPanelProps {
  session: SessionState;
  stock: StockIdentity;
  isAutoPlaying: boolean;
  autoPlaySpeed: AutoPlaySpeed;
  eventCountdownMs?: number | null;
  onCancelEventCountdown?: () => void;
  onSetAutoPlaying: (next: boolean) => void;
  onSetAutoPlaySpeed: (speed: AutoPlaySpeed) => void;
  onStepNext: () => void;
  onSetViewIndex: (idx: number) => void;
  onReturnToCurrent: () => void;
  onRequestBranchFromView: () => void;
}

const HISTORICAL_RANGE_OPTIONS: { id: HistoryRangePreset; label: string }[] = [
  { id: '30d', label: '近 30 交易日' },
  { id: '90d', label: '近 90 交易日' },
  { id: '180d', label: '近 180 交易日' },
  { id: '365d', label: '近 365 交易日' },
  { id: '600d', label: '近 600 交易日' },
  { id: 'ytd', label: '今年(自然年)' },
  { id: 'all', label: '全部可用' },
];

const INFINITE_RANGE_OPTIONS: { id: HistoryRangePreset; label: string }[] = [
  { id: '30d', label: '近 30 交易日' },
  { id: '90d', label: '近 90 交易日' },
  { id: 'all', label: '本局全部' },
];

const TIMEFRAME_OPTIONS: { id: Timeframe; label: string }[] = [
  { id: '1D', label: '日 K' },
  { id: '1W', label: '周 K' },
  { id: '1M', label: '月 K' },
];

export function StockChartPanel({
  session,
  stock,
  isAutoPlaying,
  autoPlaySpeed,
  eventCountdownMs = null,
  onCancelEventCountdown,
  onSetAutoPlaying,
  onSetAutoPlaySpeed,
  onStepNext,
  onSetViewIndex,
  onReturnToCurrent,
  onRequestBranchFromView,
}: StockChartPanelProps) {
  const [chartMode, setChartMode] = useState<ChartDisplayMode>('candles');
  const [timeframe, setTimeframe] = useState<Timeframe>('1D');
  const [rangePreset, setRangePreset] = useState<HistoryRangePreset>('all');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [rangeExpandedMobile, setRangeExpandedMobile] = useState(false);
  const [showIndicators, setShowIndicators] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 640, height: 320 });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const fullStockBars = useMemo(
    () => session.barsByStockId[stock.id] ?? [],
    [session.barsByStockId, stock.id]
  );
  const safeViewIndex = Math.max(
    0,
    Math.min(fullStockBars.length - 1, Math.min(session.revealedIndex, session.viewIndex))
  );
  const isReviewingPast = safeViewIndex < session.revealedIndex;
  const hasPendingEvent = session.events.some((e) => e.phase === 'pending_reveal');
  const atHistoricalEnd =
    session.mode === 'historical' && session.revealedIndex >= fullStockBars.length - 1;

  // 严格防未来泄露：先切片到 viewIndex，再做范围过滤与周/月 K 渐进聚合
  const revealedUpToView = useMemo(
    () => fullStockBars.slice(0, safeViewIndex + 1),
    [fullStockBars, safeViewIndex]
  );

  const filteredDailyBars = useMemo(
    () => filterBarsByRange(revealedUpToView, rangePreset, customStart, customEnd),
    [revealedUpToView, rangePreset, customStart, customEnd]
  );

  const displayBars = useMemo(
    () => aggregateOhlc(filteredDailyBars, timeframe),
    [filteredDailyBars, timeframe]
  );

  const indicators = useMemo(
    () => computeTechnicalIndicators(displayBars, stock.precision),
    [displayBars, stock.precision]
  );

  const rangeStats = useMemo(() => computeRangeStats(displayBars), [displayBars]);

  const currentBar = revealedUpToView[revealedUpToView.length - 1];
  const prevBar =
    revealedUpToView.length >= 2
      ? revealedUpToView[revealedUpToView.length - 2]
      : currentBar;
  const dayChangePct =
    currentBar && prevBar && prevBar.close > 0
      ? ((currentBar.close - prevBar.close) / prevBar.close) * 100
      : 0;

  const activeBar =
    hoverIdx !== null && displayBars[hoverIdx]
      ? displayBars[hoverIdx]
      : displayBars[displayBars.length - 1];
  const activeBarPrev = useMemo(() => {
    if (!activeBar) return undefined;
    const idx = hoverIdx !== null && displayBars[hoverIdx] ? hoverIdx : displayBars.length - 1;
    return displayBars[Math.max(0, idx - 1)];
  }, [activeBar, hoverIdx, displayBars]);
  const activeChangePct =
    activeBar && activeBarPrev && activeBarPrev.close > 0
      ? ((activeBar.close - activeBarPrev.close) / activeBarPrev.close) * 100
      : 0;

  const showVolume = stock.hasVolume && displayBars.some((b) => typeof b.volume === 'number' && Number.isFinite(b.volume));

  const stockTrades = useMemo(
    () =>
      session.trades.filter(
        (t) => t.stockId === stock.id && t.dayIndex <= safeViewIndex
      ),
    [session.trades, stock.id, safeViewIndex]
  );

  const stockEvents = useMemo(
    () =>
      session.events.filter(
        (e) =>
          e.phase === 'revealed' &&
          e.dayIndex <= safeViewIndex &&
          e.affectedStockIds.includes(stock.id)
      ),
    [session.events, safeViewIndex, stock.id]
  );

  useEffect(() => {
    setHoverIdx(null);
  }, [stock.id, timeframe, rangePreset, safeViewIndex]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setCanvasSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(canvasSize.width * dpr));
    canvas.height = Math.max(1, Math.floor(canvasSize.height * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawCandlestickChart(ctx, canvasSize.width, canvasSize.height, {
      bars: displayBars,
      precision: stock.precision,
      mode: chartMode,
      showVolume,
      hoverIndex: hoverIdx,
      avgCost: session.positions[stock.id]?.avgCost,
      trades: stockTrades,
      events: stockEvents,
    });
  }, [
    canvasSize,
    displayBars,
    stock.precision,
    stock.id,
    chartMode,
    showVolume,
    hoverIdx,
    session.positions,
    stockTrades,
    stockEvents,
  ]);

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (displayBars.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const { left, right } = getPlotBox(rect.width, rect.height, showVolume);
    const x = e.clientX - rect.left;
    if (x < left || x > right) {
      setHoverIdx(null);
      return;
    }
    const idx = Math.floor(((x - left) / (right - left)) * displayBars.length);
    setHoverIdx(Math.max(0, Math.min(displayBars.length - 1, idx)));
  };

  const rangeOptions =
    session.mode === 'historical' ? HISTORICAL_RANGE_OPTIONS : INFINITE_RANGE_OPTIONS;
  const isUp = dayChangePct >= 0;

  return (
    <section className="ssg-card flex flex-col overflow-hidden" aria-label="股票走势与回放区">
      {/* 顶部标的信息 */}
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 pb-3 sm:px-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-[#f1f5f9] px-2 py-0.5 text-[10.5px] font-semibold text-[#334155]">
              {stock.exchange}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                session.mode === 'historical'
                  ? 'bg-emerald-500/12 text-emerald-800'
                  : 'bg-amber-500/14 text-amber-800'
              }`}
            >
              {stock.sourceLabel}
            </span>
            {stock.adjustmentNote && (
              <span className="rounded-full bg-sky-500/12 px-2 py-0.5 text-[10.5px] font-medium text-sky-800">
                {stock.adjustmentNote}
              </span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-2">
            <h2 className="text-[20px] font-semibold tracking-tight text-[#1d1d1f] sm:text-[22px]">
              {stock.name}
            </h2>
            <span className="ssg-num text-[13.5px] font-medium text-[#7b8088]">{stock.code}</span>
          </div>
          {stock.isSimulatedTheme && (
            <div className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-900">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span>{SIM_THEME_WARNING_TEXT}</span>
            </div>
          )}
          <p className="mt-0.5 text-[11.5px] text-[#5f6368]">
            {session.mode === 'historical' && stock.availableStartDate && stock.availableEndDate
              ? `可用历史区间：${stock.availableStartDate} 至 ${stock.availableEndDate}（共 ${stock.totalTradingDays ?? fullStockBars.length} 个交易日）`
              : stock.description || '按需逐日生成的虚构模拟行情，不设固定天数上限。'}
          </p>
        </div>

        <div className="text-right">
          <div className="ssg-num text-[26px] leading-tight font-semibold tracking-tight text-[#1d1d1f]">
            {currentBar
              ? `${currencySymbol(stock.currency)}${formatPrice(currentBar.close, stock.precision)}`
              : '数据不足'}
          </div>
          <div
            className={`ssg-num mt-0.5 text-[13px] font-semibold ${
              isUp ? 'ssg-up-text' : 'ssg-down-text'
            }`}
          >
            {isUp ? '+' : ''}
            {dayChangePct.toFixed(2)}%
            <span className="ml-1.5 text-[11px] font-normal text-[#7b8088]">
              {isReviewingPast ? '回看当日' : currentBar?.date || ''}
            </span>
          </div>
        </div>
      </div>

      {/* 独立控制 1：图型 & K 线粒度（日/周/月） + 窄屏折叠时间范围开关 */}
      <div className="space-y-2 border-y border-black/[0.06] bg-[#f8f9fc] px-4 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full bg-black/[0.06] p-0.5" role="group" aria-label="图型切换">
              <button
                type="button"
                onClick={() => setChartMode('candles')}
                className={`ssg-btn inline-flex min-h-[30px] cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium ${
                  chartMode === 'candles'
                    ? 'bg-white text-[#1d1d1f] shadow-xs'
                    : 'text-[#5f6368] hover:text-[#1d1d1f]'
                }`}
              >
                <CandlestickChart className="h-3.5 w-3.5" />
                <span>K 线</span>
              </button>
              <button
                type="button"
                onClick={() => setChartMode('line')}
                className={`ssg-btn inline-flex min-h-[30px] cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium ${
                  chartMode === 'line'
                    ? 'bg-white text-[#1d1d1f] shadow-xs'
                    : 'text-[#5f6368] hover:text-[#1d1d1f]'
                }`}
              >
                <LineChart className="h-3.5 w-3.5" />
                <span>折线</span>
              </button>
            </div>

            <div className="inline-flex rounded-full border border-black/[0.08] bg-white p-0.5" role="group" aria-label="K线粒度">
              {TIMEFRAME_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTimeframe(opt.id)}
                  className={`ssg-btn min-h-[28px] cursor-pointer rounded-full px-2.5 text-[11.5px] font-medium ${
                    timeframe === opt.id
                      ? 'bg-[#1d1d1f] text-white'
                      : 'text-[#5f6368] hover:text-[#1d1d1f]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setRangeExpandedMobile((v) => !v)}
            className="ssg-btn inline-flex min-h-[30px] cursor-pointer items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 text-[11.5px] font-medium text-[#5f6368] md:hidden"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>时间范围</span>
            {rangeExpandedMobile ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>
        </div>

        {/* 独立控制 2：时间范围（只改变呈现，不推进时间、不下单） */}
        <div
          className={`${
            rangeExpandedMobile ? 'flex' : 'hidden md:flex'
          } flex-wrap items-center gap-1.5 pt-0.5`}
        >
          {rangeOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setRangePreset(opt.id)}
              className={`ssg-btn cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium ${
                rangePreset === opt.id
                  ? 'bg-[#0071e3] text-white'
                  : 'border border-black/[0.07] bg-white text-[#5f6368] hover:text-[#1d1d1f]'
              }`}
            >
              {opt.label}
            </button>
          ))}
          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            <input
              type="date"
              value={customStart}
              onChange={(e) => {
                setCustomStart(e.target.value);
                setRangePreset('custom');
              }}
              aria-label="自定义开始日期"
              className="ssg-num rounded-lg border border-black/[0.1] bg-white px-2 py-1 text-[11px] text-[#1d1d1f]"
            />
            <span className="text-[#7b8088]">至</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => {
                setCustomEnd(e.target.value);
                setRangePreset('custom');
              }}
              aria-label="自定义结束日期"
              className="ssg-num rounded-lg border border-black/[0.1] bg-white px-2 py-1 text-[11px] text-[#1d1d1f]"
            />
          </div>
        </div>
      </div>

      {/* 回看历史横条（仅当拖动时间轴到过去时提示） */}
      {isReviewingPast && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-500/20 bg-sky-50 px-4 py-2 text-[12px] text-sky-900 sm:px-5">
          <div className="flex items-center gap-1.5">
            <History className="h-3.5 w-3.5 shrink-0 text-sky-600" />
            <span>
              正在只读回看第 {safeViewIndex + 1} 日（{currentBar?.date}），不影响当前持仓、资产与下单。
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onRequestBranchFromView}
              className="ssg-btn inline-flex cursor-pointer items-center gap-1 rounded-full border border-sky-500/30 bg-white px-2.5 py-1 text-[11px] font-medium text-sky-800 hover:bg-sky-100"
            >
              <GitBranch className="h-3 w-3" />
              <span>从此创建独立分支</span>
            </button>
            <button
              type="button"
              onClick={onReturnToCurrent}
              className="ssg-btn cursor-pointer rounded-full bg-sky-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-sky-800"
            >
              返回当前进度
            </button>
          </div>
        </div>
      )}

      {/* 深色 Canvas 2D 主图 */}
      <div className="relative bg-[#0d171f] p-2 sm:p-3">
        <div className="pointer-events-none mb-1.5 flex flex-wrap items-center justify-between gap-2 px-2 text-[11px] text-slate-300 ssg-num">
          {activeBar ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
              <span className="font-medium text-slate-100">
                {activeBar.date}（{timeframe === '1D' ? '日' : timeframe === '1W' ? '周' : '月'}）
              </span>
              <span>开 {formatPrice(activeBar.open, stock.precision)}</span>
              <span>高 {formatPrice(activeBar.high, stock.precision)}</span>
              <span>低 {formatPrice(activeBar.low, stock.precision)}</span>
              <span>收 {formatPrice(activeBar.close, stock.precision)}</span>
              <span className={activeChangePct >= 0 ? 'text-[#fb617e]' : 'text-[#58d6ae]'}>
                {activeChangePct >= 0 ? '+' : ''}
                {activeChangePct.toFixed(2)}%
              </span>
              {showVolume && typeof activeBar.volume === 'number' && (
                <span className="text-slate-400">量 {formatCompactVolume(activeBar.volume)}</span>
              )}
            </div>
          ) : (
            <span>当前日期范围内没有可用交易日数据。</span>
          )}
          {rangeStats && (
            <div className="hidden items-center gap-2.5 text-[10.5px] text-slate-400 lg:flex">
              <span>{rangeStats.barCount} 根</span>
              <span>高 {formatPrice(rangeStats.high, stock.precision)}</span>
              <span>低 {formatPrice(rangeStats.low, stock.precision)}</span>
              <span>振幅 {rangeStats.amplitudePct.toFixed(1)}%</span>
            </div>
          )}
        </div>

        <div
          ref={containerRef}
          className="relative h-[270px] w-full overflow-hidden rounded-xl border border-white/[0.06] sm:h-[320px]"
        >
          {displayBars.length === 0 ? (
            <div className="flex h-full items-center justify-center px-4 text-center text-[13px] text-slate-400">
              当前自定义日期范围内没有可用行情记录，请放宽日期或切回“全部可用”。
            </div>
          ) : (
            <canvas
              ref={canvasRef}
              className="block h-full w-full touch-none"
              aria-label={`${stock.name} ${timeframe} K线图`}
              onPointerMove={handlePointerMove}
              onPointerLeave={() => setHoverIdx(null)}
            />
          )}
        </div>
      </div>

      {/* 独立控制 3：回放进度条与播放控制 */}
      <div className="space-y-2 border-t border-black/[0.06] bg-white px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onSetAutoPlaying(false);
                onSetViewIndex(0);
              }}
              disabled={safeViewIndex === 0}
              className="ssg-btn inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full border border-black/[0.09] bg-white px-2.5 text-[12px] font-medium text-[#1d1d1f] hover:bg-[#f5f6fa]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>回到起点</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (isReviewingPast) {
                  onSetViewIndex(Math.min(session.revealedIndex, safeViewIndex + 1));
                } else {
                  onStepNext();
                }
              }}
              disabled={!isReviewingPast && (session.status !== 'active' || atHistoricalEnd)}
              className="ssg-btn inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full bg-[#0071e3] px-3.5 text-[12px] font-semibold text-white hover:bg-[#0077ed]"
            >
              <span>
                {isReviewingPast
                  ? '查看后一日'
                  : hasPendingEvent
                    ? '揭晓事件影响'
                    : '单步推进'}
              </span>
              <StepForward className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (isAutoPlaying) {
                  onSetAutoPlaying(false);
                } else {
                  if (isReviewingPast) onReturnToCurrent();
                  onSetAutoPlaying(true);
                }
              }}
              disabled={session.status !== 'active' || atHistoricalEnd || hasPendingEvent}
              className={`ssg-btn inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full border px-3 text-[12px] font-medium ${
                isAutoPlaying
                  ? 'border-amber-500/40 bg-amber-50 text-amber-900'
                  : 'border-black/[0.09] bg-white text-[#1d1d1f] hover:bg-[#f5f6fa]'
              }`}
            >
              {isAutoPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span>{isAutoPlaying ? '暂停播放' : '继续自动播放'}</span>
            </button>

            <select
              value={autoPlaySpeed}
              onChange={(e) => onSetAutoPlaySpeed(Number(e.target.value) as AutoPlaySpeed)}
              aria-label="自动播放速度"
              className="min-h-[34px] rounded-full border border-black/[0.09] bg-[#f8f9fc] px-2.5 text-[11.5px] text-[#1d1d1f]"
            >
              <option value={3000}>慢看 3s/根</option>
              <option value={1500}>从容 1.5s/根</option>
              <option value={1000}>标准 1s/根</option>
              <option value={500}>较快 2根/秒</option>
              <option value={250}>疾速 4根/秒</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => setShowIndicators((v) => !v)}
            className="ssg-btn inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium text-[#5f6368] hover:bg-[#f5f6fa] hover:text-[#1d1d1f]"
          >
            <span>技术指标</span>
            {showIndicators ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>

        {/* 回放进度滑杆（仅在 0..revealedIndex 内移动） */}
        <div className="flex items-center gap-3 text-[11.5px] text-[#5f6368]">
          <span className="ssg-num shrink-0 font-medium text-[#1d1d1f]">
            进度 {safeViewIndex + 1} / {session.revealedIndex + 1} 日
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(1, session.revealedIndex)}
            value={safeViewIndex}
            disabled={session.revealedIndex === 0}
            onChange={(e) => {
              onSetAutoPlaying(false);
              onSetViewIndex(Number(e.target.value));
            }}
            aria-label="历史回放进度滑杆"
            className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-black/[0.12] accent-[#0071e3] disabled:cursor-default disabled:opacity-40"
          />
          <span className="ssg-num shrink-0 text-[#7b8088]">
            {session.mode === 'historical'
              ? `可用 ${fullStockBars.length} 日`
              : '无限生成'}
          </span>
        </div>

        {hasPendingEvent && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-medium text-amber-800">
            <span>
              {eventCountdownMs !== null
                ? `模拟事件已触发，将于 ${(eventCountdownMs / 1000).toFixed(1)}s 后自动揭晓并继续（下单或点击暂停可留出思考时间）。`
                : '倒计时已暂停，可自由买入、卖出或观望后点击「揭晓事件影响」。'}
            </span>
            {eventCountdownMs !== null && onCancelEventCountdown && (
              <button
                type="button"
                onClick={onCancelEventCountdown}
                className="ssg-btn shrink-0 cursor-pointer rounded-full border border-amber-500/35 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
              >
                暂停倒计时
              </button>
            )}
          </div>
        )}
      </div>

      {/* 技术指标作为可展开次级信息，样本不足诚实标注“数据不足” */}
      {showIndicators && (
        <div className="grid grid-cols-2 gap-2 border-t border-black/[0.06] bg-[#f8f9fc] px-4 py-3 sm:grid-cols-5 sm:px-5">
          {indicators.map((ind) => (
            <div key={ind.id} className="rounded-xl border border-black/[0.05] bg-white px-3 py-2">
              <div className="text-[11px] font-medium text-[#7b8088]">{ind.label}</div>
              {ind.status === 'ready' ? (
                <>
                  <div className="ssg-num mt-0.5 text-[13.5px] font-semibold text-[#1d1d1f]">
                    {ind.value}
                  </div>
                  <div className="mt-0.5 text-[10px] text-[#7b8088]">{ind.note}</div>
                </>
              ) : (
                <div className="mt-1 text-[11px] text-[#7b8088]">{ind.reason}</div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
