import { AlertCircle, Trophy } from 'lucide-react';
import { formatMoney, type AccountSnapshot, type MilestoneConfig } from '../engine/types';

interface AccountBannerProps {
  snapshot: AccountSnapshot;
  milestone: MilestoneConfig;
  showMilestone: boolean;
  storageError: string | null;
  onUpdateMilestone: (enabled: boolean, targetReturnPct: number) => void;
}

export function AccountBanner({
  snapshot,
  milestone,
  showMilestone,
  storageError,
  onUpdateMilestone,
}: AccountBannerProps) {
  const totalUp = snapshot.totalPnl >= 0;
  const realizedUp = snapshot.realizedPnl >= 0;
  const unrealizedUp = snapshot.unrealizedPnl >= 0;

  return (
    <div className="space-y-2.5">
      {storageError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-2xl border border-rose-500/30 bg-rose-50 px-4 py-2.5 text-[12px] text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{storageError}</span>
        </div>
      )}

      <section className="ssg-banner px-5 py-4 sm:px-6" aria-label="模拟账户摘要">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] font-medium text-[#5f6368]">模拟账户总资产</span>
              <span className="rounded-full bg-white/85 px-2 py-0.5 text-[10.5px] font-semibold text-[#334155]">
                纯现金 · {snapshot.currency}
              </span>
            </div>
            <div className="ssg-num mt-1 text-[28px] leading-tight font-semibold tracking-tight text-[#1d1d1f] sm:text-[32px]">
              {formatMoney(snapshot.totalAssets, snapshot.currency)}
            </div>
            {showMilestone && (
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11.5px]">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[#5f6368]">
                  <input
                    type="checkbox"
                    checked={milestone.enabled}
                    onChange={(e) => onUpdateMilestone(e.target.checked, milestone.targetReturnPct)}
                    className="h-3.5 w-3.5 accent-[#0071e3]"
                  />
                  <span>挑战目标回报</span>
                </label>
                {milestone.enabled && (
                  <>
                    <select
                      value={milestone.targetReturnPct}
                      onChange={(e) => onUpdateMilestone(true, Number(e.target.value))}
                      aria-label="可选目标回报率"
                      className="ssg-num rounded-full border border-black/[0.1] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#1d1d1f]"
                    >
                      {[5, 10, 15, 25, 50, 100].map((v) => (
                        <option key={v} value={v}>+{v}%</option>
                      ))}
                    </select>
                    {milestone.achievedDayIndex !== undefined && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                        <Trophy className="h-3 w-3 text-amber-600" />
                        第 {milestone.achievedDayIndex + 1} 日已达成（可继续模拟）
                      </span>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4 lg:gap-x-8">
            <div>
              <div className="text-[11.5px] text-[#5f6368]">可用现金</div>
              <div className="ssg-num mt-0.5 text-[16.5px] font-semibold text-[#1d1d1f]">
                {formatMoney(snapshot.cash, snapshot.currency)}
              </div>
              {snapshot.reservedCash > 0 && (
                <div className="ssg-num text-[10.5px] text-[#7b8088]">
                  挂单预留 {formatMoney(snapshot.reservedCash, snapshot.currency)}
                </div>
              )}
            </div>

            <div>
              <div className="text-[11.5px] text-[#5f6368]">持仓市值</div>
              <div className="ssg-num mt-0.5 text-[16.5px] font-semibold text-[#1d1d1f]">
                {formatMoney(snapshot.marketValue, snapshot.currency)}
              </div>
              <div className="ssg-num text-[10.5px] text-[#7b8088]">
                {snapshot.positions.length} 只持仓
              </div>
            </div>

            <div>
              <div className="text-[11.5px] text-[#5f6368]">未实现 / 已实现盈亏</div>
              <div
                className={`ssg-num mt-0.5 text-[15px] font-semibold ${
                  unrealizedUp ? 'ssg-up-text' : 'ssg-down-text'
                }`}
              >
                未 {unrealizedUp ? '+' : ''}
                {formatMoney(snapshot.unrealizedPnl, snapshot.currency)}
              </div>
              <div
                className={`ssg-num text-[11px] font-medium ${
                  realizedUp ? 'ssg-up-text' : 'ssg-down-text'
                }`}
              >
                已 {realizedUp ? '+' : ''}
                {formatMoney(snapshot.realizedPnl, snapshot.currency)}
              </div>
            </div>

            <div>
              <div className="text-[11.5px] text-[#5f6368]">总回报</div>
              <div
                className={`ssg-num mt-0.5 text-[16.5px] font-semibold ${
                  totalUp ? 'ssg-up-text' : 'ssg-down-text'
                }`}
              >
                {totalUp ? '+' : ''}
                {snapshot.totalReturnPct.toFixed(2)}%
              </div>
              <div
                className={`ssg-num text-[10.5px] font-medium ${
                  totalUp ? 'ssg-up-text' : 'ssg-down-text'
                }`}
              >
                {totalUp ? '+' : ''}
                {formatMoney(snapshot.totalPnl, snapshot.currency)}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
