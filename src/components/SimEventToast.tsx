import { X, ArrowUpRight, Sparkles, Pause } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  SIM_EVENT_BADGE_TEXT,
  type InfiniteSimEvent,
  type StockIdentity,
} from '../engine/types';

interface SimEventToastProps {
  event: InfiniteSimEvent | null;
  stocks: StockIdentity[];
  countdownMs?: number | null;
  countdownTotalMs?: number;
  onCancelCountdown?: () => void;
  onClose: (eventId: string) => void;
  onSelectStock: (stockId: string) => void;
  onRevealNow: () => void;
}

export function SimEventToast({
  event,
  stocks,
  countdownMs = null,
  countdownTotalMs = 3000,
  onCancelCountdown,
  onClose,
  onSelectStock,
  onRevealNow,
}: SimEventToastProps) {
  const affected = event
    ? stocks.filter((s) => event.affectedStockIds.includes(s.id))
    : [];

  return (
    <AnimatePresence>
      {event && (
        <motion.aside
          key={event.id}
          initial={{ opacity: 0, y: -12, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8, scale: 0.97 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          role="status"
          aria-live="polite"
          className="ssg-toast fixed top-3 right-3 left-3 z-40 p-4 sm:left-auto sm:w-[372px] xl:absolute xl:top-16 xl:right-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-[#f1f5f9] px-2.5 py-0.5 text-[11px] font-semibold text-[#334155]">
                {event.categoryLabel}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                  event.intensity === 'high'
                    ? 'bg-rose-100 text-rose-800'
                    : event.intensity === 'medium'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-slate-100 text-slate-700'
                }`}
              >
                {event.intensityLabel}影响
              </span>
              <span className="ssg-num text-[10.5px] text-[#7b8088]">
                第 {event.dayIndex + 1} 日
              </span>
            </div>
            <button
              type="button"
              onClick={() => onClose(event.id)}
              aria-label="关闭模拟事件通知"
              className="ssg-btn -mt-1 -mr-1 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[#7b8088] hover:bg-black/[0.06] hover:text-[#1d1d1f]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <h3 className="mt-2 text-[14.5px] leading-snug font-semibold text-[#1d1d1f]">
            {event.headline}
          </h3>
          <p className="mt-1 text-[12px] leading-relaxed text-[#5f6368]">{event.background}</p>
          <div className="mt-2 rounded-xl bg-[#f8f9fc] px-3 py-2 text-[11.5px] leading-snug text-[#334155]">
            <p className="font-medium">{event.clue}</p>
            <p className="mt-0.5 text-[#7b8088]">{event.uncertaintyNote}</p>
          </div>

          {!event.isMarketWide && affected.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {affected.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onSelectStock(s.id)}
                  className="ssg-btn inline-flex cursor-pointer items-center gap-0.5 rounded-full border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d1d1f] hover:border-[#0071e3]/40 hover:text-[#0071e3]"
                >
                  <span>{s.name}</span>
                  <ArrowUpRight className="h-3 w-3" />
                </button>
              ))}
            </div>
          )}

          {event.phase === 'pending_reveal' ? (
            <div className="mt-3 space-y-2 border-t border-black/[0.06] pt-2.5">
              {countdownMs !== null && countdownTotalMs > 0 && (
                <div className="h-1 w-full overflow-hidden rounded-full bg-black/[0.08]">
                  <div
                    className="h-full rounded-full bg-[#0071e3] transition-[width] duration-100 ease-linear"
                    style={{
                      width: `${Math.max(0, Math.min(100, (countdownMs / countdownTotalMs) * 100))}%`,
                    }}
                  />
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10.5px] font-semibold text-amber-800">
                  {SIM_EVENT_BADGE_TEXT}
                </span>
                <div className="flex items-center gap-1.5">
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
                    className="ssg-btn inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#0071e3] px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#0077ed]"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span className="ssg-num">
                      {countdownMs !== null
                        ? `揭晓 (${(countdownMs / 1000).toFixed(1)}s)`
                        : '揭晓本轮结果'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-2.5 space-y-1.5 border-t border-black/[0.06] pt-2 text-[11.5px]">
              <div className="font-medium text-[#1d1d1f]">{event.outcomeSummary}</div>
              {event.actualOutcomes && (
                <div className="flex flex-wrap gap-1.5">
                  {event.actualOutcomes.map((o) => (
                    <span
                      key={o.stockId}
                      className="ssg-num inline-flex items-center gap-1 rounded-full bg-[#f5f6fa] px-2 py-0.5 text-[11px]"
                    >
                      <span>{o.stockName}</span>
                      <span className={o.changePct >= 0 ? 'ssg-up-text font-semibold' : 'ssg-down-text font-semibold'}>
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
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
