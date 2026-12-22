import { Trophy, RefreshCw, Eye } from 'lucide-react';
import { EquityCurveChart } from '../chart/EquityCurveChart';
import { formatMoney, type SessionSummary } from '../engine/types';

interface SessionSummaryModalProps {
  summary: SessionSummary;
  onStartNew: () => void;
  onCloseInspect: () => void;
}

export function SessionSummaryModal({
  summary,
  onStartNew,
  onCloseInspect,
}: SessionSummaryModalProps) {
  const retUp = summary.totalReturnPct >= 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#0d1520]/55 p-4 backdrop-blur-xs">
      <div className="my-auto w-full max-w-2xl rounded-[26px] border border-black/[0.08] bg-white p-5 shadow-[0_24px_60px_rgba(15,23,42,0.28)] sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#0071e3] text-white">
              <Trophy className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-[20px] font-semibold text-[#1d1d1f]">本局模拟回顾</h2>
              <p className="ssg-num text-[12px] text-[#5f6368]">
                {summary.mode === 'historical' ? '历史走势回放' : '无限模拟'} · 共 {summary.durationDays} 个交易日（{summary.startDate} 至 {summary.endDate}）
              </p>
            </div>
          </div>
          <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-900">
            模拟结果 · 非投资建议
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-2xl bg-[#f8f9fc] p-3">
            <div className="text-[11px] text-[#5f6368]">初始资产</div>
            <div className="ssg-num mt-0.5 text-[15px] font-semibold text-[#1d1d1f]">
              {formatMoney(summary.initialCash, summary.currency)}
            </div>
          </div>
          <div className="rounded-2xl bg-[#f8f9fc] p-3">
            <div className="text-[11px] text-[#5f6368]">最终资产</div>
            <div className="ssg-num mt-0.5 text-[15px] font-semibold text-[#1d1d1f]">
              {formatMoney(summary.finalAssets, summary.currency)}
            </div>
          </div>
          <div className="rounded-2xl bg-[#f8f9fc] p-3">
            <div className="text-[11px] text-[#5f6368]">总回报</div>
            <div
              className={`ssg-num mt-0.5 text-[15px] font-semibold ${
                retUp ? 'ssg-up-text' : 'ssg-down-text'
              }`}
            >
              {retUp ? '+' : ''}
              {summary.totalReturnPct.toFixed(2)}%
            </div>
          </div>
          <div className="rounded-2xl bg-[#f8f9fc] p-3">
            <div className="text-[11px] text-[#5f6368]">成交 / 手续费</div>
            <div className="ssg-num mt-0.5 text-[15px] font-semibold text-[#1d1d1f]">
              {summary.tradeCount} 笔
            </div>
            <div className="ssg-num text-[10.5px] text-[#7b8088]">
              费 {formatMoney(summary.totalFeesPaid, summary.currency)}
            </div>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2.5 text-[12px]">
          <div className="flex justify-between rounded-xl border border-black/[0.06] bg-white px-3.5 py-2">
            <span className="text-[#5f6368]">已实现盈亏</span>
            <span className={`ssg-num font-semibold ${summary.realizedPnl >= 0 ? 'ssg-up-text' : 'ssg-down-text'}`}>
              {summary.realizedPnl >= 0 ? '+' : ''}
              {formatMoney(summary.realizedPnl, summary.currency)}
            </span>
          </div>
          <div className="flex justify-between rounded-xl border border-black/[0.06] bg-white px-3.5 py-2">
            <span className="text-[#5f6368]">未实现盈亏</span>
            <span className={`ssg-num font-semibold ${summary.unrealizedPnl >= 0 ? 'ssg-up-text' : 'ssg-down-text'}`}>
              {summary.unrealizedPnl >= 0 ? '+' : ''}
              {formatMoney(summary.unrealizedPnl, summary.currency)}
            </span>
          </div>
        </div>

        <div className="mt-4">
          <EquityCurveChart points={summary.equityCurve} height={190} />
        </div>

        {summary.majorEvents.length > 0 && (
          <div className="mt-4">
            <h3 className="mb-1.5 text-[13px] font-semibold text-[#1d1d1f]">
              重大模拟事件回顾（{summary.majorEvents.length}）
            </h3>
            <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1 text-[11.5px]">
              {summary.majorEvents.slice(0, 12).map((evt) => (
                <div key={evt.id} className="rounded-xl bg-[#f8f9fc] px-3 py-2">
                  <span className="font-semibold text-[#1d1d1f]">{evt.date} · {evt.headline}</span>
                  <div className="mt-0.5 text-[#5f6368]">{evt.outcomeSummary}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={onStartNew}
            className="ssg-btn inline-flex min-h-[42px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#0071e3] px-5 text-[13.5px] font-semibold text-white hover:bg-[#0077ed]"
          >
            <RefreshCw className="h-4 w-4" />
            <span>开启新局</span>
          </button>
          <button
            type="button"
            onClick={onCloseInspect}
            className="ssg-btn inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-black/[0.1] bg-white px-5 text-[13.5px] font-medium text-[#334155] hover:bg-[#f5f6fa]"
          >
            <Eye className="h-4 w-4" />
            <span>返回查看盘面</span>
          </button>
        </div>
      </div>
    </div>
  );
}
