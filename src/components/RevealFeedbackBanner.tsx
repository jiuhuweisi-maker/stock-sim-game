import { formatMoney, type CurrencyCode, type RevealFeedback } from '../engine/types';

interface RevealFeedbackBannerProps {
  feedback: RevealFeedback;
  currency: CurrencyCode;
}

export function RevealFeedbackBanner({ feedback, currency }: RevealFeedbackBannerProps) {
  const deltaUp = feedback.assetsDelta >= 0;

  return (
    <section
      aria-label="最新揭晓反馈"
      className="ssg-card flex flex-col gap-2 px-4 py-3 text-[12px] sm:flex-row sm:items-center sm:justify-between sm:px-5"
    >
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-[#0071e3]/10 px-2 py-0.5 text-[10.5px] font-semibold text-[#0071e3]">
            最新反馈 · {feedback.date}
          </span>
          <span className="font-medium text-[#1d1d1f]">{feedback.progressNote}</span>
        </div>

        {feedback.event && (
          <div className="text-[#5f6368]">
            事件「{feedback.event.headline}」→ {feedback.event.outcomeSummary}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          {feedback.stockMoves.slice(0, 5).map((m) => (
            <span
              key={m.stockId}
              className="ssg-num rounded-full bg-[#f5f6fa] px-2 py-0.5 text-[11px] text-[#334155]"
            >
              {m.stockName}{' '}
              <strong className={m.changePct >= 0 ? 'ssg-up-text' : 'ssg-down-text'}>
                {m.changePct >= 0 ? '+' : ''}
                {m.changePct.toFixed(2)}%
              </strong>
            </span>
          ))}
        </div>

        {feedback.positionChanges.length > 0 && (
          <div className="text-[11.5px] text-emerald-800">
            {feedback.positionChanges.join(' · ')}
          </div>
        )}
      </div>

      <div className="shrink-0 text-left sm:text-right">
        <div className="text-[11px] text-[#7b8088]">本轮资产变动</div>
        <div
          className={`ssg-num text-[15px] font-semibold ${
            deltaUp ? 'ssg-up-text' : 'ssg-down-text'
          }`}
        >
          {deltaUp ? '+' : ''}
          {formatMoney(feedback.assetsDelta, currency)}
        </div>
        <div className="ssg-num text-[10.5px] text-[#7b8088]">
          当前 {formatMoney(feedback.assetsAfter, currency)}
        </div>
      </div>
    </section>
  );
}
