import { X, ArrowUpRight, Sparkles, Pause, ChevronUp, ChevronDown, ShoppingCart } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  SIM_EVENT_BADGE_TEXT,
  type InfiniteSimEvent,
  type StockIdentity,
} from '../engine/types';

interface SimEventToastProps {
  event: InfiniteSimEvent | null;
  pendingEvent?: InfiniteSimEvent | null;
  stocks: StockIdentity[];
  countdownMs?: number | null;
  countdownTotalMs?: number;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  onExpandEvent?: (eventId: string) => void;
  /** 嵌入 auto-height iframe 时由父窗口传入的视口顶部偏移（null 表示独立访问） */
  embeddedTopOffset?: number | null;
  embeddedViewportHeight?: number | null;
  onGoToOrder?: () => void;
  onCancelCountdown?: () => void;
  onClose: (eventId: string) => void;
  onSelectStock: (stockId: string) => void;
  onRevealNow: () => void;
}

/**
 * 屏幕右上角固定跟随的突发新闻通知卡：
 * - 独立访问：position: fixed 锚定视口右上角（兼容安全区 env(safe-area-inset-*)）。
 * - 嵌入 auto-height iframe：跟随父窗口 ssg:viewport 消息实时 translate3d 停靠在可视区右上角。
 * - 支持一键折叠为紧凑胶囊；即便点击关闭，只要仍有待决策事件，右上角仍保留脉冲微胶囊防误以为卡死。
 */
export function SimEventToast({
  event,
  pendingEvent = null,
  stocks,
  countdownMs = null,
  countdownTotalMs = 3000,
  collapsed = false,
  onToggleCollapsed,
  onExpandEvent,
  embeddedTopOffset = null,
  embeddedViewportHeight = null,
  onGoToOrder,
  onCancelCountdown,
  onClose,
  onSelectStock,
  onRevealNow,
}: SimEventToastProps) {
  // 若玩家已关闭弹窗但仍有待决策的突发新闻，保留微胶囊兜底提示行情暂停原因
  const activeEvent = event ?? pendingEvent;
  const isDismissedPending = !event && Boolean(pendingEvent);
  const showCollapsedPill = Boolean(activeEvent && (collapsed || isDismissedPending));

  const affected = activeEvent
    ? stocks.filter((s) => activeEvent.affectedStockIds.includes(s.id))
    : [];

  const isEmbedded = embeddedTopOffset !== null;
  const vh = embeddedViewportHeight ?? 760;
  // 计算嵌入式 translateY 偏移，避免超出可视区或底部
  const maxBodyH = isEmbedded
    ? Math.max(180, Math.min(420, Math.round(vh * 0.62)))
    : undefined;
  const clampedTop = isEmbedded
    ? Math.max(12, Math.round(embeddedTopOffset + 8))
    : 0;

  const positionClass = isEmbedded
    ? 'fixed top-0 right-3 z-50 sm:right-4'
    : 'fixed top-[max(12px,env(safe-area-inset-top))] right-[max(12px,env(safe-area-inset-right))] z-50 sm:top-4 sm:right-4';

  const positionStyle = isEmbedded
    ? { transform: `translate3d(0, ${clampedTop}px, 0)` }
    : undefined;

  const isPending = activeEvent?.phase === 'pending_reveal';

  const statusText = !isPending
    ? '新闻影响已揭晓 · 即将自动收起'
    : countdownMs !== null
      ? '突发新闻 · 行情已暂停待决策'
      : '突发新闻 · 等待决策（行情未卡死，点“揭晓”继续）';

  return (
    <div
      className={`${positionClass} pointer-events-none flex flex-col items-end transition-transform duration-75 ease-out`}
      style={positionStyle}
    >
      <AnimatePresence mode="wait">
        {activeEvent && showCollapsedPill && (
          <motion.div
            key={`pill-${activeEvent.id}`}
            initial={{ opacity: 0, y: -8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.96 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            role="status"
            aria-live="polite"
            data-event-toast="pill"
            className="ssg-toast pointer-events-auto flex max-w-[min(320px,calc(100vw-24px))] items-center gap-2 rounded-full border border-amber-400/45 px-3 py-2 shadow-lg"
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 rounded-full ${
                isPending ? 'animate-pulse bg-amber-500' : 'bg-emerald-500'
              }`}
            />
            <button
              type="button"
              onClick={() => {
                if (isDismissedPending && onExpandEvent) {
                  onExpandEvent(activeEvent.id);
                } else {
                  onToggleCollapsed?.();
                }
              }}
              className="flex min-w-0 cursor-pointer items-center gap-1.5 text-left"
              title="展开突发新闻详情"
            >
              <span className="truncate text-[12px] font-semibold text-[#1d1e26]">
                {isPending ? '突发新闻 · 待决策' : '新闻已揭晓'}
              </span>
              {isPending && countdownMs !== null && (
                <span className="ssg-num shrink-0 text-[11px] font-semibold text-amber-700">
                  {(countdownMs / 1000).toFixed(1)}s
                </span>
              )}
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#585b68]" />
            </button>
            {isPending && (
              <button
                type="button"
                onClick={onRevealNow}
                className="ssg-btn inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[#0f766e] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#115e59]"
              >
                <Sparkles className="h-3 w-3" />
                <span>揭晓</span>
              </button>
            )}
          </motion.div>
        )}

        {activeEvent && !showCollapsedPill && (
          <motion.aside
            key={activeEvent.id}
            initial={{ opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            role="status"
            aria-live="polite"
            data-event-toast="card"
            className="ssg-toast pointer-events-auto flex w-[min(336px,calc(100vw-24px))] flex-col overflow-hidden sm:w-[376px]"
          >
            {/* 醒目顶部状态带：避免行情暂停被误认为卡死 */}
            <div
              className={`flex items-center justify-between gap-2 border-b px-3.5 py-2 text-[11px] font-semibold ${
                isPending
                  ? 'border-amber-400/35 bg-amber-50/95 text-amber-900'
                  : 'border-emerald-400/25 bg-emerald-50/90 text-emerald-900'
              }`}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    isPending ? 'animate-pulse bg-amber-500' : 'bg-emerald-500'
                  }`}
                />
                <span className="truncate">{statusText}</span>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {onToggleCollapsed && (
                  <button
                    type="button"
                    onClick={onToggleCollapsed}
                    aria-label="收起为右上角胶囊"
                    title="收起为右上角胶囊"
                    className="ssg-btn inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-current/70 hover:bg-black/[0.07] hover:text-current"
                  >
                    <ChevronUp className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onClose(activeEvent.id)}
                  aria-label="关闭模拟事件通知"
                  title={isPending ? '收起提示（待决策微胶囊保留在右上角）' : '关闭提示'}
                  className="ssg-btn inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-current/70 hover:bg-black/[0.07] hover:text-current"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* 可滚动正文区（横屏矮视口自动内部滚动，操作栏固定可见） */}
            <div
              className="overflow-y-auto px-3.5 pt-3 pb-2.5 sm:px-4"
              style={
                maxBodyH
                  ? { maxHeight: `${maxBodyH}px` }
                  : { maxHeight: 'min(58dvh, 380px)' }
              }
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-[#f1f5f9] px-2.5 py-0.5 text-[11px] font-semibold text-[#334155]">
                  {activeEvent.categoryLabel}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                    activeEvent.intensity === 'high'
                      ? 'bg-rose-100 text-rose-800'
                      : activeEvent.intensity === 'medium'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {activeEvent.intensityLabel}影响
                </span>
                <span className="ssg-num text-[10.5px] text-[#626572]">
                  第 {activeEvent.dayIndex + 1} 日
                </span>
              </div>

              <h3 className="mt-2 text-[14px] leading-snug font-semibold text-[#1d1e26] sm:text-[14.5px]">
                {activeEvent.headline}
              </h3>
              <p className="mt-1 text-[12px] leading-relaxed text-[#585b68]">
                {activeEvent.background}
              </p>
              <div className="mt-2 rounded-xl bg-[#f4f6f9] px-3 py-2 text-[11.5px] leading-snug text-[#334155]">
                <p className="font-medium">{activeEvent.clue}</p>
                <p className="mt-0.5 text-[#626572]">{activeEvent.uncertaintyNote}</p>
              </div>

              {!activeEvent.isMarketWide && affected.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {affected.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onSelectStock(s.id)}
                      className="ssg-btn inline-flex cursor-pointer items-center gap-0.5 rounded-full border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d1e26] hover:border-[#0f766e]/40 hover:text-[#0f766e]"
                    >
                      <span>{s.name}</span>
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  ))}
                </div>
              )}

              {!isPending && (
                <div className="mt-2.5 space-y-1.5 border-t border-black/[0.06] pt-2 text-[11.5px]">
                  <div className="font-medium text-[#1d1e26]">{activeEvent.outcomeSummary}</div>
                  {activeEvent.actualOutcomes && (
                    <div className="flex flex-wrap gap-1.5">
                      {activeEvent.actualOutcomes.map((o) => (
                        <span
                          key={o.stockId}
                          className="ssg-num inline-flex items-center gap-1 rounded-full bg-[#f5f6fa] px-2 py-0.5 text-[11px]"
                        >
                          <span>{o.stockName}</span>
                          <span
                            className={
                              o.changePct >= 0
                                ? 'ssg-up-text font-semibold'
                                : 'ssg-down-text font-semibold'
                            }
                          >
                            {o.changePct >= 0 ? '+' : ''}
                            {o.changePct.toFixed(2)}%
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="text-[10.5px] font-semibold text-amber-800">
                    {SIM_EVENT_BADGE_TEXT}
                  </div>
                </div>
              )}
            </div>

            {/* 固定底部操作栏（待决策态始终可见，不随内部滚动消失） */}
            {isPending && (
              <div className="space-y-2 border-t border-black/[0.06] bg-white/96 px-3.5 py-2.5 sm:px-4">
                {countdownMs !== null && countdownTotalMs > 0 && (
                  <div className="h-1 w-full overflow-hidden rounded-full bg-black/[0.08]">
                    <div
                      className="h-full rounded-full bg-[#0f766e] transition-[width] duration-100 ease-linear"
                      style={{
                        width: `${Math.max(0, Math.min(100, (countdownMs / countdownTotalMs) * 100))}%`,
                      }}
                    />
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold text-amber-800">
                    {SIM_EVENT_BADGE_TEXT}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {onGoToOrder && (
                      <button
                        type="button"
                        onClick={onGoToOrder}
                        className="ssg-btn inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#0f766e]/30 bg-teal-50 px-2.5 py-1 text-[11px] font-medium text-[#0f766e] hover:bg-teal-100 xl:hidden"
                      >
                        <ShoppingCart className="h-3 w-3" />
                        <span>下单</span>
                      </button>
                    )}
                    {countdownMs !== null && onCancelCountdown && (
                      <button
                        type="button"
                        onClick={onCancelCountdown}
                        className="ssg-btn inline-flex cursor-pointer items-center gap-1 rounded-full border border-black/[0.1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#334155] hover:bg-[#f5f6fa]"
                      >
                        <Pause className="h-3 w-3" />
                        <span>暂停</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onRevealNow}
                      className="ssg-btn inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#0f766e] px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#115e59]"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span className="ssg-num">
                        {countdownMs !== null
                          ? `揭晓 (${(countdownMs / 1000).toFixed(1)}s)`
                          : '揭晓继续'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </motion.aside>
        )}
      </AnimatePresence>
    </div>
  );
}
