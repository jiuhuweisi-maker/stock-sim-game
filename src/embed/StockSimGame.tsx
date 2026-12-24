import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { CandlestickChart, ShoppingCart, ListChecks } from 'lucide-react';
import { TopHeader } from '../components/TopHeader';
import { AccountBanner } from '../components/AccountBanner';
import { WatchlistPanel } from '../components/WatchlistPanel';
import { OrderPanel, type OrderPanelSignal } from '../components/OrderPanel';
import { SimEventToast } from '../components/SimEventToast';
import { RevealFeedbackBanner } from '../components/RevealFeedbackBanner';
import { TradingActivityPanel } from '../components/TradingActivityPanel';
import { DataSourceModal } from '../components/DataSourceModal';
import { CreateStockModal } from '../components/CreateStockModal';
import { SessionSummaryModal } from '../components/SessionSummaryModal';
import { ConfirmModal } from '../components/ConfirmModal';
import { StockChartPanel, type AutoPlaySpeed } from '../chart/StockChartPanel';
import { SimSegmented } from '../components/ui/SimSegmented';
import { CompatibleApiStockProvider } from '../data/compatibleApiProvider';
import type { StockSearchMatch } from '../data/provider';
import { buildSessionSummary, computeAccountSnapshot } from '../engine/account';
import {
  loadImportedStocks,
  saveImportedStock,
  saveSessionIncremental,
} from '../engine/indexedDbStore';
import { createCustomInfiniteStock } from '../engine/infiniteEngine';
import {
  createBranchFromView,
  createHistoricalSession,
  createInfiniteSession,
  sessionReducer,
} from '../engine/sessionReducer';
import type {
  GameMode,
  HistoricalStockSeries,
  OrderType,
  TradeSide,
} from '../engine/types';
import { createEmbedBridge, type OutboundBridgeEvent } from './bridge';

export interface StockSimGameProps {
  initialMode?: GameMode;
  initialSeed?: string;
  embedded?: boolean;
  allowedParentOrigins?: string[];
  onExit?: () => void;
  onGameEvent?: (event: OutboundBridgeEvent) => void;
  className?: string;
}

type NarrowTab = 'chart' | 'order' | 'activity';

const EVENT_AUTO_CONTINUE_MS = 3000;

export function StockSimGame({
  initialMode = 'infinite',
  initialSeed = 'INF-2026',
  embedded = false,
  allowedParentOrigins = [],
  onExit,
  onGameEvent,
  className = '',
}: StockSimGameProps) {
  const [session, dispatch] = useReducer(
    sessionReducer,
    { initialSeed },
    (init) => createInfiniteSession({ seed: init.initialSeed })
  );

  const [importedSeries, setImportedSeries] = useState<HistoricalStockSeries[]>([]);
  const [apiBaseUrl, setApiBaseUrl] = useState('');
  const apiProviderRef = useRef(new CompatibleApiStockProvider(''));

  const [isAutoPlaying, setIsAutoPlaying] = useState(false);
  const [autoPlaySpeed, setAutoPlaySpeed] = useState<AutoPlaySpeed>(1000);
  const [eventCountdownMs, setEventCountdownMs] = useState<number | null>(null);
  const wasAutoPlayingBeforeEventRef = useRef(false);
  const handledPendingEventIdRef = useRef<string | null>(null);
  const isAutoPlayingRef = useRef(false);
  isAutoPlayingRef.current = isAutoPlaying;
  const [narrowTab, setNarrowTab] = useState<NarrowTab>('chart');
  const [orderSignal, setOrderSignal] = useState<OrderPanelSignal | null>(null);
  const [isInIframeState, setIsInIframeState] = useState(embedded);
  const [embedViewport, setEmbedViewport] = useState<{
    topOffset: number;
    viewportHeight: number;
  } | null>(null);
  const [toastCollapsed, setToastCollapsed] = useState(false);
  const contentMeasureRef = useRef<HTMLDivElement | null>(null);

  // 嵌入主站 iframe 时：去掉内部多余滚动条，并用 ResizeObserver 节流上报真实高度实现无缝单滚动条
  // 同时接收父窗口 ssg:viewport 消息，确保右上角突发新闻卡片跟随父页滚动
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    let isInIframe = embedded;
    try {
      isInIframe = embedded || window.self !== window.top;
    } catch {
      isInIframe = true;
    }
    setIsInIframeState(isInIframe);
    if (!isInIframe) return;

    document.documentElement.dataset.ssgEmbedded = 'true';

    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      const data = e.data as {
        type?: string;
        topOffset?: number;
        viewportHeight?: number;
      } | null;
      if (data?.type === 'ssg:viewport' && typeof data.topOffset === 'number') {
        setEmbedViewport({
          topOffset: Math.max(0, Math.round(data.topOffset)),
          viewportHeight:
            typeof data.viewportHeight === 'number' && data.viewportHeight > 200
              ? Math.round(data.viewportHeight)
              : 760,
        });
      }
    };
    window.addEventListener('message', onMessage);

    let lastHeight = 0;
    let raf = 0;
    const reportHeight = () => {
      raf = 0;
      const el = contentMeasureRef.current;
      if (!el) return;
      const h = Math.ceil(el.getBoundingClientRect().height) + 8;
      if (h > 300 && Math.abs(h - lastHeight) > 4) {
        lastHeight = h;
        window.parent.postMessage({ type: 'ssg:resize', height: h }, window.location.origin);
      }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(reportHeight);
    };

    const el = contentMeasureRef.current;
    let ro: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(schedule);
      ro.observe(el);
    }
    window.addEventListener('resize', schedule);
    reportHeight();
    const initTimer = window.setTimeout(reportHeight, 260);

    return () => {
      window.clearTimeout(initTimer);
      if (raf) cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('message', onMessage);
      window.removeEventListener('resize', schedule);
      delete document.documentElement.dataset.ssgEmbedded;
    };
  }, [embedded]);

  const [dataModalOpen, setDataModalOpen] = useState(false);
  const [createStockModal, setCreateStockModal] = useState<{ open: boolean; prefill?: string }>({
    open: false,
  });
  const [summaryDismissed, setSummaryDismissed] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    action: () => void;
  } | null>(null);

  // 初始化加载已导入的 CSV 历史股票（若有）
  useEffect(() => {
    let active = true;
    loadImportedStocks().then((list) => {
      if (!active) return;
      setImportedSeries(list);
      if (initialMode === 'historical' && list.length > 0) {
        const hist = createHistoricalSession(list);
        dispatch({ type: 'REPLACE_SESSION', session: hist });
      }
    });
    return () => {
      active = false;
    };
  }, [initialMode]);

  // 自动分段持久化到 IndexedDB，失败时明确提示用户
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      saveSessionIncremental(session).then((res) => {
        if (cancelled) return;
        if (!res.ok) {
          dispatch({ type: 'SET_STORAGE_ERROR', error: res.errorMessage });
        } else if (session.storageError) {
          dispatch({ type: 'SET_STORAGE_ERROR', error: null });
        }
      });
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [session]);

  const pendingEvent = useMemo(
    () => session.events.find((e) => e.phase === 'pending_reveal') ?? null,
    [session.events]
  );
  const hasPendingEvent = Boolean(pendingEvent);

  const cancelEventCountdown = useCallback(() => {
    setEventCountdownMs(null);
    wasAutoPlayingBeforeEventRef.current = false;
  }, []);

  const revealPendingEventNow = useCallback(() => {
    const resume = wasAutoPlayingBeforeEventRef.current;
    setEventCountdownMs(null);
    wasAutoPlayingBeforeEventRef.current = false;
    dispatch({ type: 'STEP_NEXT' });
    if (resume && session.status === 'active') {
      setIsAutoPlaying(true);
    }
  }, [session.status]);

  // 出现新的待揭晓模拟事件时：先暂停常规播放并启动 3 秒自动继续倒计时
  useEffect(() => {
    if (!pendingEvent || session.mode !== 'infinite' || session.status !== 'active') {
      if (!pendingEvent) {
        handledPendingEventIdRef.current = null;
        setEventCountdownMs(null);
      }
      return;
    }
    if (handledPendingEventIdRef.current === pendingEvent.id) return;
    handledPendingEventIdRef.current = pendingEvent.id;
    wasAutoPlayingBeforeEventRef.current = isAutoPlayingRef.current;
    setIsAutoPlaying(false);
    setToastCollapsed(false);
    setEventCountdownMs(EVENT_AUTO_CONTINUE_MS);
  }, [pendingEvent, session.mode, session.status]);

  // 3 秒倒计时递减，归零后自动揭晓并恢复此前的自动播放状态
  useEffect(() => {
    if (eventCountdownMs === null) return;
    if (eventCountdownMs <= 0) {
      const resume = wasAutoPlayingBeforeEventRef.current;
      setEventCountdownMs(null);
      wasAutoPlayingBeforeEventRef.current = false;
      dispatch({ type: 'STEP_NEXT' });
      if (resume && session.status === 'active') {
        setIsAutoPlaying(true);
      }
      return;
    }
    const timer = window.setTimeout(() => {
      setEventCountdownMs((prev) => (prev === null ? null : Math.max(0, prev - 100)));
    }, 100);
    return () => window.clearTimeout(timer);
  }, [eventCountdownMs, session.status]);

  // 对局结束或切后台时立即停播并取消倒计时
  useEffect(() => {
    if (session.status !== 'active') {
      setIsAutoPlaying(false);
      cancelEventCountdown();
    }
  }, [session.status, cancelEventCountdown]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        setIsAutoPlaying(false);
        cancelEventCountdown();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [cancelEventCountdown]);

  useEffect(() => {
    if (!isAutoPlaying || hasPendingEvent) return;
    const timer = window.setInterval(() => {
      dispatch({ type: 'STEP_NEXT' });
    }, autoPlaySpeed);
    return () => window.clearInterval(timer);
  }, [isAutoPlaying, autoPlaySpeed, hasPendingEvent]);

  const bridge = useMemo(
    () =>
      createEmbedBridge({
        enabled: embedded,
        allowedParentOrigins,
        onCommand: (cmd) => {
          setIsAutoPlaying(false);
          if (cmd.command === 'reset' || cmd.command === 'new-seed') {
            dispatch({
              type: 'REPLACE_SESSION',
              session: createInfiniteSession({ seed: cmd.seed }),
            });
          }
        },
      }),
    [embedded, allowedParentOrigins]
  );

  const snapshot = useMemo(() => computeAccountSnapshot(session), [session]);

  useEffect(() => {
    const unlisten = bridge.listen();
    bridge.post({
      channel: 'jiuhuweisi:stock-sim-game:v1',
      type: 'ssg:ready',
      payload: {
        version: '2.0.0',
        seed: session.seed,
        mode: session.mode,
      },
    });
    return unlisten;
  }, [bridge, session.seed, session.mode]);

  useEffect(() => {
    const evt: OutboundBridgeEvent = {
      channel: 'jiuhuweisi:stock-sim-game:v1',
      type: 'ssg:summary',
      payload: {
        day: session.revealedIndex + 1,
        mode: session.mode,
        status: session.status,
        returnPct: Number(snapshot.totalReturnPct.toFixed(2)),
      },
    };
    bridge.post(evt);
    onGameEvent?.(evt);
  }, [
    bridge,
    onGameEvent,
    session.revealedIndex,
    session.mode,
    session.status,
    snapshot.totalReturnPct,
  ]);

  const selectedStock =
    session.stocks.find((s) => s.id === session.selectedStockId) ?? session.stocks[0];

  const activeToastEvent = useMemo(() => {
    if (!session.activeEventToastId) return null;
    return session.events.find((e) => e.id === session.activeEventToastId) ?? null;
  }, [session.activeEventToastId, session.events]);

  // 模拟事件揭晓后 4 秒自动收起右上角浮卡，避免长时间遮挡看盘区域
  useEffect(() => {
    if (!activeToastEvent || activeToastEvent.phase !== 'revealed') return;
    const id = activeToastEvent.id;
    const timer = window.setTimeout(() => {
      dispatch({ type: 'DISMISS_EVENT_TOAST', eventId: id });
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [activeToastEvent]);

  const sessionSummary = useMemo(
    () => (session.status === 'finished' ? buildSessionSummary(session) : null),
    [session]
  );

  const handleSaveApiBaseUrl = useCallback((url: string) => {
    setApiBaseUrl(url);
    apiProviderRef.current.setBaseUrl(url);
  }, []);

  const handleSwitchMode = useCallback(
    (targetMode: GameMode) => {
      if (targetMode === session.mode) return;
      setIsAutoPlaying(false);
      setSummaryDismissed(false);
      if (targetMode === 'infinite') {
        dispatch({ type: 'REPLACE_SESSION', session: createInfiniteSession() });
      } else {
        if (importedSeries.length === 0) {
          setDataModalOpen(true);
        } else {
          dispatch({
            type: 'REPLACE_SESSION',
            session: createHistoricalSession(importedSeries),
          });
        }
      }
    },
    [session.mode, importedSeries]
  );

  const handleLoadHistoricalSeries = useCallback(
    (series: HistoricalStockSeries) => {
      setIsAutoPlaying(false);
      const startFresh = () => {
        setSummaryDismissed(false);
        const list = [
          series,
          ...importedSeries.filter((item) => item.stock.id !== series.stock.id),
        ];
        dispatch({
          type: 'REPLACE_SESSION',
          session: createHistoricalSession(list, series.stock.id),
        });
        setNarrowTab('chart');
      };

      if (
        session.mode === 'historical' &&
        session.currency !== series.stock.currency &&
        (session.trades.length > 0 || session.pendingOrders.length > 0)
      ) {
        setPendingConfirm({
          title: '切换报价币种将开启新账户',
          description: `当前账户为 ${session.currency}，所选股票「${series.stock.name}」报价币种为 ${series.stock.currency}。为避免混币计算，切换将开启独立的 ${series.stock.currency} 历史回放新局。`,
          confirmLabel: '确认开启新局',
          action: () => {
            setPendingConfirm(null);
            startFresh();
          },
        });
        return;
      }

      startFresh();
    },
    [importedSeries, session.mode, session.currency, session.trades.length, session.pendingOrders.length]
  );

  const handleImportCsvSeries = useCallback(
    async (series: HistoricalStockSeries) => {
      setIsAutoPlaying(false);
      setImportedSeries((prev) => [
        series,
        ...prev.filter((item) => item.stock.id !== series.stock.id),
      ]);
      const saveRes = await saveImportedStock(series);
      if (!saveRes.ok) {
        dispatch({ type: 'SET_STORAGE_ERROR', error: saveRes.errorMessage });
      }
      setSummaryDismissed(false);
      const nextList = [
        series,
        ...importedSeries.filter((item) => item.stock.id !== series.stock.id),
      ];
      dispatch({
        type: 'REPLACE_SESSION',
        session: createHistoricalSession(nextList, series.stock.id),
      });
      setDataModalOpen(false);
      setNarrowTab('chart');
    },
    [importedSeries]
  );

  const handleSelectApiMatch = useCallback(async (match: StockSearchMatch) => {
    setIsAutoPlaying(false);
    try {
      const series = await apiProviderRef.current.loadHistory(match.id, {
        adjusted: Boolean(match.adjustmentAvailable),
      });
      await handleImportCsvSeries(series);
    } catch (err) {
      dispatch({
        type: 'SET_STORAGE_ERROR',
        error: `拉取历史数据失败：${err instanceof Error ? err.message : '未知错误'}`,
      });
    }
  }, [handleImportCsvSeries]);

  const handleCreateCustomStock = useCallback(
    (params: {
      name: string;
      code: string;
      sector: string;
      initialPrice: number;
      volatilityLevel: 'low' | 'medium' | 'high';
      isSimulatedTheme: boolean;
    }) => {
      setIsAutoPlaying(false);
      const refBars = session.barsByStockId[session.stocks[0]?.id ?? ''] ?? [];
      const existingDates = refBars.slice(0, session.revealedIndex + 1).map((b) => b.date);
      const { stock, bars } = createCustomInfiniteStock({
        ...params,
        currency: session.currency,
        existingDates,
        seed: session.seed,
      });

      if (session.mode !== 'infinite') {
        const inf = createInfiniteSession({ currency: 'CNY' });
        const infDates = (inf.barsByStockId[inf.stocks[0].id] ?? []).map((b) => b.date);
        const created = createCustomInfiniteStock({
          ...params,
          currency: inf.currency,
          existingDates: infDates,
          seed: inf.seed,
        });
        dispatch({
          type: 'REPLACE_SESSION',
          session: {
            ...inf,
            stocks: [...inf.stocks, created.stock],
            barsByStockId: { ...inf.barsByStockId, [created.stock.id]: created.bars },
            selectedStockId: created.stock.id,
          },
        });
        return;
      }

      dispatch({ type: 'ADD_CUSTOM_STOCK', stock, bars });
      setNarrowTab('chart');
    },
    [session.barsByStockId, session.stocks, session.revealedIndex, session.currency, session.seed, session.mode]
  );

  const handleRequestBranchFromView = useCallback(() => {
    setIsAutoPlaying(false);
    setPendingConfirm({
      title: '从当前历史位置创建独立分支？',
      description: `将在第 ${session.viewIndex + 1} 日创建一个独立分支新局（初始现金 ${session.initialCash}），原有对局不会被覆盖。`,
      confirmLabel: '创建独立分支',
      action: () => {
        setPendingConfirm(null);
        setSummaryDismissed(false);
        dispatch({ type: 'REPLACE_SESSION', session: createBranchFromView(session) });
      },
    });
  }, [session]);

  const handleRestartSession = useCallback(() => {
    setIsAutoPlaying(false);
    setSummaryDismissed(false);
    if (session.mode === 'historical' && importedSeries.length > 0) {
      dispatch({
        type: 'REPLACE_SESSION',
        session: createHistoricalSession(importedSeries, session.selectedStockId),
      });
    } else {
      dispatch({ type: 'REPLACE_SESSION', session: createInfiniteSession() });
    }
  }, [session.mode, session.selectedStockId, importedSeries]);

  const handlePlaceOrder = useCallback(
    (payload: {
      stockId: string;
      side: TradeSide;
      orderType: OrderType;
      shares: number;
      limitPrice?: number;
    }) => {
      cancelEventCountdown();
      dispatch({ type: 'PLACE_ORDER', ...payload });
    },
    [cancelEventCountdown]
  );

  const showExitButton = Boolean(onExit) || (embedded && bridge.allowedOrigins.length > 0);

  return (
    <div
      ref={contentMeasureRef}
      className={`ssg-root w-full ${embedded ? 'p-2 sm:p-3' : 'min-h-[100dvh] px-3 py-3.5 sm:px-5 sm:py-5'} ${className}`}
    >
      <div className="relative mx-auto flex w-full max-w-[1440px] flex-col gap-3.5">
        <TopHeader
          session={session}
          showExitButton={showExitButton}
          onExit={() => {
            setIsAutoPlaying(false);
            bridge.post({ channel: 'jiuhuweisi:stock-sim-game:v1', type: 'ssg:exit' });
            onExit?.();
          }}
          onSwitchMode={handleSwitchMode}
          onOpenDataModal={() => setDataModalOpen(true)}
          onFinishSession={() => {
            setIsAutoPlaying(false);
            setSummaryDismissed(false);
            dispatch({ type: 'FINISH_SESSION' });
          }}
          onRestartSession={handleRestartSession}
        />

        <AccountBanner
          snapshot={snapshot}
          milestone={session.milestone}
          showMilestone={session.mode === 'infinite'}
          storageError={session.storageError}
          onUpdateMilestone={(enabled, targetReturnPct) =>
            dispatch({ type: 'SET_MILESTONE', enabled, targetReturnPct })
          }
        />

        {session.lastFeedback && (
          <RevealFeedbackBanner feedback={session.lastFeedback} currency={session.currency} />
        )}

        {/* 窄屏分区标签切换（弹簧滑动胶囊） */}
        <SimSegmented<NarrowTab>
          layoutId="ssg-narrow-tab"
          ariaLabel="手机端视图切换"
          role="tablist"
          tone="teal"
          fullWidth
          size="md"
          value={narrowTab}
          onChange={setNarrowTab}
          className="xl:hidden"
          options={[
            {
              id: 'chart',
              label: (
                <>
                  <CandlestickChart className="h-3.5 w-3.5" />
                  <span>行情看图</span>
                </>
              ),
            },
            {
              id: 'order',
              label: (
                <>
                  <ShoppingCart className="h-3.5 w-3.5" />
                  <span>买卖下单</span>
                </>
              ),
            },
            {
              id: 'activity',
              label: (
                <>
                  <ListChecks className="h-3.5 w-3.5" />
                  <span>持仓({snapshot.positions.length + session.pendingOrders.length})</span>
                </>
              ),
            },
          ]}
        />

        {/* 桌面三栏布局 / 窄屏单列切换 */}
        <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-[248px_minmax(0,1fr)_326px]">
          <div className="order-1 xl:order-none">
            <WatchlistPanel
              session={session}
              importedSeries={importedSeries}
              apiConfigured={apiProviderRef.current.isConfigured()}
              onSearchApi={(q) => apiProviderRef.current.search(q)}
              onSelectApiMatch={handleSelectApiMatch}
              onSelectSessionStock={(id) => {
                setIsAutoPlaying(false);
                cancelEventCountdown();
                dispatch({ type: 'SELECT_STOCK', stockId: id });
                setNarrowTab('chart');
              }}
              onOpenCreateStock={(prefill) =>
                setCreateStockModal({ open: true, prefill })
              }
              onOpenDataModal={() => setDataModalOpen(true)}
              onLoadHistoricalSeries={handleLoadHistoricalSeries}
            />
          </div>

          <div className={narrowTab === 'chart' ? 'min-w-0' : 'hidden xl:block min-w-0'}>
            {selectedStock && (
              <StockChartPanel
                session={session}
                stock={selectedStock}
                isAutoPlaying={isAutoPlaying}
                autoPlaySpeed={autoPlaySpeed}
                eventCountdownMs={eventCountdownMs}
                onCancelEventCountdown={cancelEventCountdown}
                onSetAutoPlaying={setIsAutoPlaying}
                onSetAutoPlaySpeed={setAutoPlaySpeed}
                onStepNext={() => {
                  if (hasPendingEvent) {
                    revealPendingEventNow();
                  } else {
                    dispatch({ type: 'STEP_NEXT' });
                  }
                }}
                onSetViewIndex={(idx) => {
                  cancelEventCountdown();
                  dispatch({ type: 'SET_VIEW_INDEX', index: idx });
                }}
                onReturnToCurrent={() => dispatch({ type: 'RETURN_TO_CURRENT' })}
                onRequestBranchFromView={handleRequestBranchFromView}
              />
            )}
          </div>

          <div className={narrowTab === 'order' ? 'min-w-0' : 'hidden xl:block min-w-0'}>
            {selectedStock && (
              <OrderPanel
                session={session}
                stock={selectedStock}
                signal={orderSignal}
                onPlaceOrder={handlePlaceOrder}
              />
            )}
          </div>
        </div>

        {/* 持仓 / 待成交委托 / 最近成交 / 模拟事件记录 */}
        <div className={narrowTab === 'activity' ? 'block' : 'hidden xl:block'}>
          <TradingActivityPanel
            session={session}
            snapshot={snapshot}
            onSelectStock={(id) => {
              setIsAutoPlaying(false);
              dispatch({ type: 'SELECT_STOCK', stockId: id });
              setNarrowTab('chart');
            }}
            onQuickSell={(id) => {
              setIsAutoPlaying(false);
              dispatch({ type: 'SELECT_STOCK', stockId: id });
              setOrderSignal({ nonce: Date.now(), side: 'sell', orderType: 'market' });
              setNarrowTab('order');
            }}
            onGuideToBuy={() => {
              setOrderSignal({ nonce: Date.now(), side: 'buy', orderType: 'market' });
              setNarrowTab('order');
            }}
            onGuideToLimit={() => {
              setOrderSignal({ nonce: Date.now(), side: 'buy', orderType: 'limit' });
              setNarrowTab('order');
            }}
            onCancelOrder={(orderId) => dispatch({ type: 'CANCEL_ORDER', orderId })}
            onOpenEventToast={(eventId) => dispatch({ type: 'OPEN_EVENT_TOAST', eventId })}
          />
        </div>
        {/* 屏幕右上角固定跟随的突发新闻通知卡（电脑/手机竖屏/横屏及 iframe 嵌入均随滚动跟随） */}
        {session.mode === 'infinite' && (
          <SimEventToast
            event={activeToastEvent}
            pendingEvent={pendingEvent}
            stocks={session.stocks}
            countdownMs={eventCountdownMs}
            countdownTotalMs={EVENT_AUTO_CONTINUE_MS}
            collapsed={toastCollapsed}
            onToggleCollapsed={() => setToastCollapsed((v) => !v)}
            onExpandEvent={(eventId) => {
              setToastCollapsed(false);
              dispatch({ type: 'OPEN_EVENT_TOAST', eventId });
            }}
            embeddedTopOffset={isInIframeState ? (embedViewport?.topOffset ?? 0) : null}
            embeddedViewportHeight={
              isInIframeState ? (embedViewport?.viewportHeight ?? 760) : null
            }
            onGoToOrder={() => {
              setIsAutoPlaying(false);
              cancelEventCountdown();
              setNarrowTab('order');
            }}
            onCancelCountdown={cancelEventCountdown}
            onClose={(eventId) => {
              cancelEventCountdown();
              dispatch({ type: 'DISMISS_EVENT_TOAST', eventId });
            }}
            onSelectStock={(stockId) => {
              setIsAutoPlaying(false);
              cancelEventCountdown();
              dispatch({ type: 'SELECT_STOCK', stockId });
              setNarrowTab('chart');
            }}
            onRevealNow={revealPendingEventNow}
          />
        )}
      </div>

      {dataModalOpen && (
        <DataSourceModal
          apiBaseUrl={apiBaseUrl}
          onSaveApiBaseUrl={handleSaveApiBaseUrl}
          onImportCsvSeries={handleImportCsvSeries}
          onClose={() => setDataModalOpen(false)}
        />
      )}

      {createStockModal.open && (
        <CreateStockModal
          prefillName={createStockModal.prefill}
          currency={session.mode === 'infinite' ? session.currency : 'CNY'}
          onCreate={handleCreateCustomStock}
          onClose={() => setCreateStockModal({ open: false })}
        />
      )}

      {sessionSummary && !summaryDismissed && (
        <SessionSummaryModal
          summary={sessionSummary}
          onStartNew={handleRestartSession}
          onCloseInspect={() => setSummaryDismissed(true)}
        />
      )}

      {pendingConfirm && (
        <ConfirmModal
          title={pendingConfirm.title}
          description={pendingConfirm.description}
          confirmLabel={pendingConfirm.confirmLabel}
          onConfirm={pendingConfirm.action}
          onCancel={() => setPendingConfirm(null)}
        />
      )}
    </div>
  );
}
