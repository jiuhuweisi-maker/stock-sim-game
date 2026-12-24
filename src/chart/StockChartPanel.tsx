import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  ZoomIn,
} from 'lucide-react';
import { SimSelect } from '../components/ui/SimSelect';
import { SimSegmented } from '../components/ui/SimSegmented';
import { SimSlider } from '../components/ui/SimSlider';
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
  const [touchLockedIdx, setTouchLockedIdx] = useState<number | null>(null);
  const [wheelZoomEnabled, setWheelZoomEnabled] = useState(false);
  const [isDraggingPan, setIsDraggingPan] = useState(false);
  const [isPinching, setIsPinching] = useState(false);
  // 连续浮点视口窗口（null 表示显示全量 [0, total]），用于 140ms 阻尼平滑缩放与平移
  const [viewWindow, setViewWindow] = useState<{ start: number; end: number } | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 640, height: 320 });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewWindowRef = useRef<{ start: number; end: number } | null>(null);
  const targetStartRef = useRef<number>(0);
  const targetEndRef = useRef<number>(0);
  const viewRafRef = useRef<number>(0);
  const viewLastNowRef = useRef<number>(0);
  const prevTotalRef = useRef<number>(0);
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    pointerId: number;
    startX: number;
    startWindowStart: number;
    startWindowEnd: number;
    lastX: number;
    lastTime: number;
    vxBarsPerMs: number;
  } | null>(null);
  const pinchRef = useRef<{
    startDist: number;
    startMidX: number;
    startWindowStart: number;
    startWindowEnd: number;
    anchorFrac: number;
  } | null>(null);
  const tapRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    isHorizontalPan: boolean;
    startWindowStart: number;
    startWindowEnd: number;
  } | null>(null);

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

  const fullDisplayBars = useMemo(
    () => aggregateOhlc(filteredDailyBars, timeframe),
    [filteredDailyBars, timeframe]
  );

  const MIN_VISIBLE_BARS = 12;

  const stopViewRaf = useCallback(() => {
    if (viewRafRef.current) {
      cancelAnimationFrame(viewRafRef.current);
      viewRafRef.current = 0;
    }
  }, []);

  const clampWindow = useCallback((start: number, end: number, total: number) => {
    if (total <= MIN_VISIBLE_BARS) return { start: 0, end: total };
    const span = Math.max(MIN_VISIBLE_BARS, Math.min(total, end - start));
    let nextStart = start;
    let nextEnd = nextStart + span;
    if (nextStart < 0) {
      nextStart = 0;
      nextEnd = span;
    }
    if (nextEnd > total) {
      nextEnd = total;
      nextStart = Math.max(0, total - span);
    }
    return { start: nextStart, end: nextEnd };
  }, []);

  const animateViewWindow = useCallback(() => {
    stopViewRaf();
    viewLastNowRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(64, Math.max(4, now - viewLastNowRef.current));
      viewLastNowRef.current = now;
      const total = fullDisplayBarsRef.current.length;
      if (total <= 0) {
        viewRafRef.current = 0;
        return;
      }
      const cur = viewWindowRef.current ?? { start: 0, end: total };
      const tStart = targetStartRef.current;
      const tEnd = targetEndRef.current;
      // ~140ms 收敛 95% 的指数阻尼
      const alpha = 1 - Math.exp(-dt / 45);
      const nextStart = cur.start + (tStart - cur.start) * alpha;
      const nextEnd = cur.end + (tEnd - cur.end) * alpha;

      const settled = Math.abs(nextStart - tStart) < 0.04 && Math.abs(nextEnd - tEnd) < 0.04;
      const finalStart = settled ? tStart : nextStart;
      const finalEnd = settled ? tEnd : nextEnd;
      const isFull = finalEnd - finalStart >= total - 0.5 && finalStart <= 0.5;

      if (isFull && settled) {
        viewWindowRef.current = null;
        setViewWindow(null);
      } else {
        const nextWin = { start: finalStart, end: finalEnd };
        viewWindowRef.current = nextWin;
        setViewWindow(nextWin);
      }

      if (!settled) {
        viewRafRef.current = requestAnimationFrame(tick);
      } else {
        viewRafRef.current = 0;
      }
    };
    viewRafRef.current = requestAnimationFrame(tick);
  }, [stopViewRaf]);

  const setTargetWindow = useCallback(
    (start: number, end: number, total: number, immediate = false) => {
      const clamped = clampWindow(start, end, total);
      targetStartRef.current = clamped.start;
      targetEndRef.current = clamped.end;
      const isFull = clamped.end - clamped.start >= total - 0.5 && clamped.start <= 0.5;
      if (immediate) {
        stopViewRaf();
        if (isFull) {
          viewWindowRef.current = null;
          setViewWindow(null);
        } else {
          viewWindowRef.current = clamped;
          setViewWindow(clamped);
        }
        return;
      }
      animateViewWindow();
    },
    [animateViewWindow, clampWindow, stopViewRaf]
  );

  const resetView = useCallback(
    (immediate = false) => {
      const total = fullDisplayBarsRef.current.length;
      if (total <= 0) {
        stopViewRaf();
        viewWindowRef.current = null;
        setViewWindow(null);
        return;
      }
      setTargetWindow(0, total, total, immediate);
    },
    [setTargetWindow, stopViewRaf]
  );

  const fullDisplayBarsRef = useRef(fullDisplayBars);
  fullDisplayBarsRef.current = fullDisplayBars;

  // 根据平滑视口切片，不破坏防未来泄露
  const displayBars = useMemo(() => {
    const total = fullDisplayBars.length;
    if (total === 0 || !viewWindow) return fullDisplayBars;
    const startIdx = Math.max(0, Math.min(total - 1, Math.floor(viewWindow.start)));
    const endIdx = Math.max(startIdx + 1, Math.min(total, Math.ceil(viewWindow.end)));
    if (startIdx === 0 && endIdx === total) return fullDisplayBars;
    return fullDisplayBars.slice(startIdx, endIdx);
  }, [fullDisplayBars, viewWindow]);

  const isZoomedOrPanned = useMemo(() => {
    const total = fullDisplayBars.length;
    if (!viewWindow || total <= MIN_VISIBLE_BARS) return false;
    return viewWindow.end - viewWindow.start < total - 0.5 || viewWindow.start > 0.5;
  }, [fullDisplayBars.length, viewWindow]);

  const isZoomedOrPannedRef = useRef(isZoomedOrPanned);
  isZoomedOrPannedRef.current = isZoomedOrPanned;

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

  const activeHoverIdx = hoverIdx ?? touchLockedIdx;

  const activeBar =
    activeHoverIdx !== null && displayBars[activeHoverIdx]
      ? displayBars[activeHoverIdx]
      : displayBars[displayBars.length - 1];
  const activeBarPrev = useMemo(() => {
    if (!activeBar) return undefined;
    const idx =
      activeHoverIdx !== null && displayBars[activeHoverIdx]
        ? activeHoverIdx
        : displayBars.length - 1;
    return displayBars[Math.max(0, idx - 1)];
  }, [activeBar, activeHoverIdx, displayBars]);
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
    setTouchLockedIdx(null);
  }, [stock.id, timeframe, rangePreset, safeViewIndex]);

  useEffect(() => {
    stopViewRaf();
    viewWindowRef.current = null;
    targetStartRef.current = 0;
    targetEndRef.current = fullDisplayBarsRef.current.length;
    setViewWindow(null);
    prevTotalRef.current = fullDisplayBarsRef.current.length;
  }, [stock.id, timeframe, rangePreset, stopViewRaf]);

  // 推进新增 K 线时：若当前视口贴在右侧则自动跟随最新右边界
  useEffect(() => {
    const total = fullDisplayBars.length;
    const prevTotal = prevTotalRef.current;
    prevTotalRef.current = total;
    if (total === prevTotal || total === 0) return;
    const cur = viewWindowRef.current;
    if (!cur) {
      targetStartRef.current = 0;
      targetEndRef.current = total;
      return;
    }
    const delta = total - prevTotal;
    const wasAtRightEdge = cur.end >= prevTotal - 1.2;
    if (delta > 0 && wasAtRightEdge) {
      setTargetWindow(cur.start + delta, cur.end + delta, total, false);
    } else if (cur.end > total || cur.start > total) {
      setTargetWindow(cur.start, Math.min(total, cur.end), total, false);
    }
  }, [fullDisplayBars.length, setTargetWindow]);

  useEffect(() => () => stopViewRaf(), [stopViewRaf]);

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
      hoverIndex: activeHoverIdx,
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
    activeHoverIdx,
    session.positions,
    stockTrades,
    stockEvents,
  ]);

  const wheelZoomEnabledRef = useRef(wheelZoomEnabled);
  wheelZoomEnabledRef.current = wheelZoomEnabled;
  const showVolumeRef = useRef(showVolume);
  showVolumeRef.current = showVolume;
  const displayBarsRef = useRef(displayBars);
  displayBarsRef.current = displayBars;

  const indexFromClientX = useCallback((clientX: number) => {
    const canvas = canvasRef.current;
    const bars = displayBarsRef.current;
    if (!canvas || bars.length === 0) return null;
    const rect = canvas.getBoundingClientRect();
    const { left, right } = getPlotBox(rect.width, rect.height, showVolumeRef.current);
    const x = clientX - rect.left;
    if (x < left || x > right) return null;
    const idx = Math.floor(((x - left) / (right - left)) * bars.length);
    return Math.max(0, Math.min(bars.length - 1, idx));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const total = fullDisplayBarsRef.current.length;
    if (total <= MIN_VISIBLE_BARS) return;
    const cur = viewWindowRef.current ?? { start: 0, end: total };
    if (cur.end - cur.start >= total - 0.5) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    stopViewRaf();
    dragRef.current = {
      active: true,
      moved: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startWindowStart: cur.start,
      startWindowEnd: cur.end,
      lastX: e.clientX,
      lastTime: performance.now(),
      vxBarsPerMs: 0,
    };
    setIsDraggingPan(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (drag && drag.active && e.pointerId === drag.pointerId) {
      const rect = e.currentTarget.getBoundingClientRect();
      const { left, right } = getPlotBox(rect.width, rect.height, showVolume);
      const spanPx = Math.max(1, right - left);
      const total = fullDisplayBarsRef.current.length;
      const curCount = drag.startWindowEnd - drag.startWindowStart;
      const dx = e.clientX - drag.startX;
      if (Math.abs(dx) > 3) {
        drag.moved = true;
        setHoverIdx(null);
      }
      const deltaBars = -(dx / spanPx) * curCount;
      const now = performance.now();
      const dt = Math.max(4, now - drag.lastTime);
      const stepBars = -((e.clientX - drag.lastX) / spanPx) * curCount;
      drag.vxBarsPerMs = stepBars / dt;
      drag.lastX = e.clientX;
      drag.lastTime = now;
      setTargetWindow(
        drag.startWindowStart + deltaBars,
        drag.startWindowEnd + deltaBars,
        total,
        true
      );
      return;
    }

    if (e.pointerType === 'touch') return;
    setHoverIdx(indexFromClientX(e.clientX));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || !drag.active || e.pointerId !== drag.pointerId) return;
    dragRef.current = null;
    setIsDraggingPan(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
    const total = fullDisplayBarsRef.current.length;
    const cur = viewWindowRef.current ?? { start: 0, end: total };
    const curCount = cur.end - cur.start;
    if (drag.moved && Math.abs(drag.vxBarsPerMs) > 0.008) {
      const inertia = Math.max(
        -curCount * 0.25,
        Math.min(curCount * 0.25, drag.vxBarsPerMs * 110)
      );
      setTargetWindow(cur.start + inertia, cur.end + inertia, total, false);
    }
  };

  // 原生 non-passive wheel 监听：普通上下滚动透传页面不劫持；开启滚轮缩放或 Ctrl/Alt 时以光标为锚点平滑缩放
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const total = fullDisplayBarsRef.current.length;
      if (total <= MIN_VISIBLE_BARS) return;

      const absX = Math.abs(e.deltaX);
      const absY = Math.abs(e.deltaY);
      const cur = {
        start: viewWindowRef.current?.start ?? 0,
        end: viewWindowRef.current?.end ?? total,
      };
      const tStart = viewRafRef.current ? targetStartRef.current : cur.start;
      const tEnd = viewRafRef.current ? targetEndRef.current : cur.end;
      const curCount = Math.max(MIN_VISIBLE_BARS, tEnd - tStart);

      if (absX > absY && absX > 2 && curCount < total - 0.5) {
        e.preventDefault();
        const shift = (e.deltaX / 120) * Math.max(2, curCount * 0.14);
        setTargetWindow(tStart + shift, tEnd + shift, total, false);
        return;
      }

      if (wheelZoomEnabledRef.current || e.ctrlKey || e.altKey) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const { left, right } = getPlotBox(rect.width, rect.height, showVolumeRef.current);
        const spanPx = Math.max(1, right - left);
        const anchorFrac = Math.max(0, Math.min(1, (e.clientX - rect.left - left) / spanPx));
        const anchorBar = tStart + anchorFrac * curCount;
        const factor = e.deltaY < 0 ? 0.84 : 1.18;
        const nextCount = Math.max(MIN_VISIBLE_BARS, Math.min(total, curCount * factor));
        if (nextCount >= total - 0.5) {
          setTargetWindow(0, total, total, false);
        } else {
          const nextStart = anchorBar - anchorFrac * nextCount;
          setTargetWindow(nextStart, nextStart + nextCount, total, false);
        }
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setTargetWindow]);

  // 触屏手势：双指捏合锚定缩放（必做）+ 单指轻点锁定 OHLC + 缩放态单指横向平移（不阻断纵向滚屏）
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const getDist = (t1: Touch, t2: Touch) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

    const onTouchStart = (e: TouchEvent) => {
      const total = fullDisplayBarsRef.current.length;
      if (e.touches.length === 2 && total > MIN_VISIBLE_BARS) {
        e.preventDefault();
        const [t1, t2] = [e.touches[0], e.touches[1]];
        const rect = el.getBoundingClientRect();
        const { left, right } = getPlotBox(rect.width, rect.height, showVolumeRef.current);
        const spanPx = Math.max(1, right - left);
        const midX = (t1.clientX + t2.clientX) / 2;
        const anchorFrac = Math.max(0, Math.min(1, (midX - rect.left - left) / spanPx));
        const cur = viewWindowRef.current ?? { start: 0, end: total };
        pinchRef.current = {
          startDist: Math.max(12, getDist(t1, t2)),
          startMidX: midX,
          startWindowStart: cur.start,
          startWindowEnd: cur.end,
          anchorFrac,
        };
        tapRef.current = null;
        setIsPinching(true);
        setHoverIdx(null);
      } else if (e.touches.length === 1) {
        const t = e.touches[0];
        const cur = viewWindowRef.current ?? { start: 0, end: total };
        tapRef.current = {
          startX: t.clientX,
          startY: t.clientY,
          startTime: performance.now(),
          isHorizontalPan: false,
          startWindowStart: cur.start,
          startWindowEnd: cur.end,
        };
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      const total = fullDisplayBarsRef.current.length;
      if (e.touches.length === 2 && pinchRef.current && total > MIN_VISIBLE_BARS) {
        e.preventDefault();
        const [t1, t2] = [e.touches[0], e.touches[1]];
        const p = pinchRef.current;
        const curDist = Math.max(12, getDist(t1, t2));
        const scale = p.startDist / curDist;
        const startCount = p.startWindowEnd - p.startWindowStart;
        const nextCount = Math.max(MIN_VISIBLE_BARS, Math.min(total, startCount * scale));
        const rect = el.getBoundingClientRect();
        const { left, right } = getPlotBox(rect.width, rect.height, showVolumeRef.current);
        const spanPx = Math.max(1, right - left);
        const midX = (t1.clientX + t2.clientX) / 2;
        const panDeltaBars = -((midX - p.startMidX) / spanPx) * nextCount;
        const anchorBar = p.startWindowStart + p.anchorFrac * startCount;
        const nextStart = anchorBar - p.anchorFrac * nextCount + panDeltaBars;
        setTargetWindow(nextStart, nextStart + nextCount, total, false);
        return;
      }

      if (e.touches.length === 1 && tapRef.current && isZoomedOrPannedRef.current) {
        const t = e.touches[0];
        const tap = tapRef.current;
        const dx = t.clientX - tap.startX;
        const dy = t.clientY - tap.startY;
        if (!tap.isHorizontalPan && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          tap.isHorizontalPan = true;
        }
        if (tap.isHorizontalPan) {
          e.preventDefault();
          const rect = el.getBoundingClientRect();
          const { left, right } = getPlotBox(rect.width, rect.height, showVolumeRef.current);
          const spanPx = Math.max(1, right - left);
          const curCount = tap.startWindowEnd - tap.startWindowStart;
          const deltaBars = -(dx / spanPx) * curCount;
          setTargetWindow(
            tap.startWindowStart + deltaBars,
            tap.startWindowEnd + deltaBars,
            total,
            true
          );
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2 && pinchRef.current) {
        pinchRef.current = null;
        setIsPinching(false);
      }
      const tap = tapRef.current;
      if (e.touches.length === 0 && tap) {
        tapRef.current = null;
        const elapsed = performance.now() - tap.startTime;
        const touch = e.changedTouches[0];
        if (!tap.isHorizontalPan && touch && elapsed < 320) {
          const moved = Math.hypot(touch.clientX - tap.startX, touch.clientY - tap.startY);
          if (moved < 10) {
            const idx = indexFromClientX(touch.clientX);
            setTouchLockedIdx((prev) => (prev === idx || idx === null ? null : idx));
          }
        }
      }
    };

    const onTouchCancel = () => {
      pinchRef.current = null;
      tapRef.current = null;
      setIsPinching(false);
    };

    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchCancel);
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [indexFromClientX, setTargetWindow]);

  // 图表内跟随光标的浮层 OHLC 提示框坐标（自动左右翻转防遮挡）
  const floatingTooltip = useMemo(() => {
    if (isDraggingPan || isPinching || activeHoverIdx === null) return null;
    const bar = displayBars[activeHoverIdx];
    if (!bar) return null;
    const { width, height } = canvasSize;
    if (width < 220 || height < 140) return null;
    const { left, right, top, bottom } = getPlotBox(width, height, showVolume);
    const span = Math.max(1, right - left);
    const count = displayBars.length;
    const hx = left + ((activeHoverIdx + 0.5) / Math.max(1, count)) * span;
    let rawHigh = -Infinity;
    let rawLow = Infinity;
    for (const b of displayBars) {
      rawHigh = Math.max(rawHigh, chartMode === 'candles' ? b.high : b.close);
      rawLow = Math.min(rawLow, chartMode === 'candles' ? b.low : b.close);
    }
    const margin = (rawHigh - rawLow) * 0.1 || Math.max(rawHigh * 0.03, 0.5);
    const maxVal = rawHigh + margin;
    const minVal = Math.max(0.01, rawLow - margin);
    const hy = bottom - ((bar.close - minVal) / (maxVal - minVal || 1)) * (bottom - top);

    const cardW = 148;
    const cardH = showVolume && typeof bar.volume === 'number' ? 114 : 96;
    const placeLeft = hx > left + span * 0.54;
    const tx = placeLeft
      ? Math.max(left + 6, hx - cardW - 14)
      : Math.min(right - cardW - 4, hx + 14);
    const ty = Math.max(top + 4, Math.min(bottom - cardH - 4, hy - cardH / 2));

    const prev = displayBars[Math.max(0, activeHoverIdx - 1)];
    const pct = prev && prev.close > 0 ? ((bar.close - prev.close) / prev.close) * 100 : 0;
    return { bar, tx, ty, pct, isUp: pct >= 0 };
  }, [activeHoverIdx, canvasSize, chartMode, displayBars, isDraggingPan, isPinching, showVolume]);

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
            <SimSegmented<ChartDisplayMode>
              layoutId="ssg-chart-mode"
              ariaLabel="图型切换"
              value={chartMode}
              onChange={setChartMode}
              options={[
                {
                  id: 'candles',
                  label: (
                    <>
                      <CandlestickChart className="h-3.5 w-3.5" />
                      <span>K 线</span>
                    </>
                  ),
                },
                {
                  id: 'line',
                  label: (
                    <>
                      <LineChart className="h-3.5 w-3.5" />
                      <span>折线</span>
                    </>
                  ),
                },
              ]}
            />

            <SimSegmented<Timeframe>
              layoutId="ssg-chart-timeframe"
              ariaLabel="K线粒度"
              tone="dark"
              value={timeframe}
              onChange={setTimeframe}
              options={TIMEFRAME_OPTIONS.map((opt) => ({
                id: opt.id,
                label: opt.label,
              }))}
            />

            <button
              type="button"
              aria-pressed={wheelZoomEnabled}
              onClick={() => setWheelZoomEnabled((v) => !v)}
              title="开启后可在图表上用鼠标滚轮缩放 K 线（未开启时也可按住 Ctrl + 滚轮缩放，普通滚动不劫持页面）"
              className={`ssg-btn hidden min-h-[30px] cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium sm:inline-flex ${
                wheelZoomEnabled
                  ? 'border-[#0f766e]/35 bg-[#0f766e]/10 text-[#0f766e]'
                  : 'border-black/[0.08] bg-white text-[#585b68] hover:text-[#1d1e26]'
              }`}
            >
              <ZoomIn className="h-3.5 w-3.5" />
              <span>滚轮缩放</span>
            </button>

            {isZoomedOrPanned && (
              <button
                type="button"
                onClick={() => resetView(false)}
                className="ssg-btn inline-flex min-h-[30px] cursor-pointer items-center rounded-full border border-black/[0.08] bg-white px-2.5 text-[11px] font-medium text-[#1d1e26] hover:bg-[#f5f5f2]"
              >
                重置视图
              </button>
            )}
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
          } flex-wrap items-center gap-2 pt-0.5`}
        >
          <div className="max-w-full overflow-x-auto pb-0.5">
            <SimSegmented<HistoryRangePreset>
              layoutId="ssg-range-preset"
              ariaLabel="时间范围切换"
              tone="teal"
              value={rangePreset}
              onChange={(id) => setRangePreset(id)}
              options={rangeOptions.map((opt) => ({
                id: opt.id,
                label: opt.label,
              }))}
            />
          </div>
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
          data-chart-zoomed={isZoomedOrPanned ? 'true' : 'false'}
          data-chart-pinching={isPinching ? 'true' : 'false'}
          className="relative h-[270px] w-full overflow-hidden rounded-xl border border-white/[0.06] sm:h-[320px]"
        >
          {displayBars.length === 0 ? (
            <div className="flex h-full items-center justify-center px-4 text-center text-[13px] text-slate-400">
              当前自定义日期范围内没有可用行情记录，请放宽日期或切回“全部可用”。
            </div>
          ) : (
            <>
              <canvas
                ref={canvasRef}
                className={`block h-full w-full touch-pan-y select-none ${
                  isDraggingPan
                    ? 'cursor-grabbing'
                    : isZoomedOrPanned
                      ? 'cursor-grab'
                      : 'cursor-crosshair'
                }`}
                aria-label={`${stock.name} ${timeframe} K线图`}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onPointerLeave={() => {
                  if (!dragRef.current) setHoverIdx(null);
                }}
              />
              {floatingTooltip && (
                <div
                  aria-hidden="true"
                  data-ohlc-tooltip="true"
                  style={{
                    transform: `translate3d(${floatingTooltip.tx}px, ${floatingTooltip.ty}px, 0)`,
                  }}
                  className="pointer-events-none absolute left-0 top-0 z-20 w-[148px] rounded-lg border border-white/14 bg-[#0b131d]/92 px-2.5 py-2 text-[10.5px] leading-snug text-slate-200 shadow-lg backdrop-blur-sm transition-[transform,opacity] duration-100 ease-out ssg-num"
                >
                  <div className="mb-1 flex items-center justify-between gap-2 border-b border-white/10 pb-1">
                    <span className="font-semibold text-white">{floatingTooltip.bar.date}</span>
                    <span
                      className={`font-semibold ${
                        floatingTooltip.isUp ? 'text-[#fb617e]' : 'text-[#58d6ae]'
                      }`}
                    >
                      {floatingTooltip.isUp ? '+' : ''}
                      {floatingTooltip.pct.toFixed(2)}%
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10.5px]">
                    <span className="text-slate-400">
                      开 <strong className="font-medium text-slate-100">{formatPrice(floatingTooltip.bar.open, stock.precision)}</strong>
                    </span>
                    <span className="text-slate-400">
                      收 <strong className="font-medium text-slate-100">{formatPrice(floatingTooltip.bar.close, stock.precision)}</strong>
                    </span>
                    <span className="text-slate-400">
                      高 <strong className="font-medium text-slate-100">{formatPrice(floatingTooltip.bar.high, stock.precision)}</strong>
                    </span>
                    <span className="text-slate-400">
                      低 <strong className="font-medium text-slate-100">{formatPrice(floatingTooltip.bar.low, stock.precision)}</strong>
                    </span>
                  </div>
                  {showVolume && typeof floatingTooltip.bar.volume === 'number' && (
                    <div className="mt-1 border-t border-white/10 pt-1 text-[10px] text-slate-400">
                      量 <span className="text-slate-200">{formatCompactVolume(floatingTooltip.bar.volume)}</span>
                    </div>
                  )}
                </div>
              )}
            </>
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

            <SimSelect
              size="sm"
              ariaLabel="自动播放速度"
              value={String(autoPlaySpeed)}
              onValueChange={(v) => onSetAutoPlaySpeed(Number(v) as AutoPlaySpeed)}
              options={[
                { value: '3000', label: '慢看 3s/根' },
                { value: '1500', label: '从容 1.5s/根' },
                { value: '1000', label: '标准 1s/根' },
                { value: '500', label: '较快 2根/秒' },
                { value: '250', label: '疾速 4根/秒' },
              ]}
            />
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

        {/* 回放进度弹性滑杆（支持鼠标滑轮精细 ±1 日步进与日期气泡） */}
        <div className="flex items-center gap-3 text-[11.5px] text-[#585b68]">
          <span className="ssg-num shrink-0 font-medium text-[#1d1e26]">
            进度 {safeViewIndex + 1} / {session.revealedIndex + 1} 日
          </span>
          <SimSlider
            min={0}
            max={Math.max(1, session.revealedIndex)}
            value={safeViewIndex}
            disabled={session.revealedIndex === 0}
            onValueChange={(nextIdx) => {
              onSetAutoPlaying(false);
              onSetViewIndex(nextIdx);
            }}
            formatTooltip={(idx) => {
              const bar = fullStockBars[Math.max(0, Math.min(fullStockBars.length - 1, idx))];
              return bar ? `第 ${idx + 1} 日 · ${bar.date}` : `第 ${idx + 1} 日`;
            }}
            ariaLabel="历史回放进度滑杆"
          />
          <span className="ssg-num shrink-0 text-[#626572]">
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
