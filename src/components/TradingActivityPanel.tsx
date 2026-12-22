import { Briefcase, Clock, ReceiptText, Newspaper, X, ArrowUpRight } from 'lucide-react';
import {
  formatMoney,
  formatPrice,
  SIM_EVENT_BADGE_TEXT,
  type AccountSnapshot,
  type SessionState,
} from '../engine/types';

interface TradingActivityPanelProps {
  session: SessionState;
  snapshot: AccountSnapshot;
  onSelectStock: (stockId: string) => void;
  onQuickSell: (stockId: string) => void;
  onGuideToBuy: () => void;
  onGuideToLimit: () => void;
  onCancelOrder: (orderId: string) => void;
  onOpenEventToast: (eventId: string) => void;
}

export function TradingActivityPanel({
  session,
  snapshot,
  onSelectStock,
  onQuickSell,
  onGuideToBuy,
  onGuideToLimit,
  onCancelOrder,
  onOpenEventToast,
}: TradingActivityPanelProps) {
  return (
    <div className="space-y-4">
      {/* 1. 当前持仓 */}
      <section className="ssg-card overflow-hidden" aria-label="当前持仓">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Briefcase className="h-4 w-4 text-[#0071e3]" />
            <h3 className="text-[15px] font-semibold text-[#1d1d1f]">
              当前持仓
              <span className="ssg-num ml-1.5 rounded-full bg-[#f1f5f9] px-2 py-0.5 text-[11px] font-medium text-[#5f6368]">
                {snapshot.positions.length}
              </span>
            </h3>
          </div>
          <span className="ssg-num text-[12px] text-[#5f6368]">
            市值 {formatMoney(snapshot.marketValue, session.currency)}
          </span>
        </div>

        {snapshot.positions.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-5 py-7 text-center">
            <p className="text-[13px] font-medium text-[#334155]">还没有股票持仓</p>
            <p className="max-w-sm text-[12px] text-[#7b8088]">
              从自选股选择一只标的，在下单面板使用虚拟现金买入整股即可开始。
            </p>
            <button
              type="button"
              onClick={onGuideToBuy}
              className="ssg-btn mt-1 min-h-[36px] cursor-pointer rounded-full bg-[#0071e3] px-4 text-[12px] font-semibold text-white hover:bg-[#0077ed]"
            >
              去完成首笔买入
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[660px] border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-black/[0.05] bg-[#f8f9fc] text-[11px] font-medium text-[#5f6368]">
                  <th className="px-5 py-2.5">股票</th>
                  <th className="px-3 py-2.5 text-right">持有股数</th>
                  <th className="px-3 py-2.5 text-right">平均成本</th>
                  <th className="px-3 py-2.5 text-right">当前模拟价</th>
                  <th className="px-3 py-2.5 text-right">浮动盈亏</th>
                  <th className="px-3 py-2.5 text-right">收益率</th>
                  <th className="px-5 py-2.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.positions.map((pos) => {
                  const up = pos.unrealizedPnl >= 0;
                  return (
                    <tr
                      key={pos.stockId}
                      className="border-b border-black/[0.04] last:border-b-0 hover:bg-[#f8f9fc]"
                    >
                      <td className="px-5 py-3">
                        <button
                          type="button"
                          onClick={() => onSelectStock(pos.stockId)}
                          className="cursor-pointer text-left font-semibold text-[#1d1d1f] hover:text-[#0071e3]"
                        >
                          {pos.stockName}
                          <span className="ssg-num ml-1.5 text-[11px] font-normal text-[#7b8088]">
                            {pos.stockCode}
                          </span>
                        </button>
                      </td>
                      <td className="ssg-num px-3 py-3 text-right font-medium text-[#1d1d1f]">
                        {pos.shares.toLocaleString('zh-CN')} 股
                        {pos.lockedShares > 0 && (
                          <div className="text-[10.5px] text-[#7b8088]">
                            已锁 {pos.lockedShares} 股
                          </div>
                        )}
                      </td>
                      <td className="ssg-num px-3 py-3 text-right text-[#5f6368]">
                        {formatPrice(pos.avgCost, 2)}
                      </td>
                      <td className="ssg-num px-3 py-3 text-right font-medium text-[#1d1d1f]">
                        {formatPrice(pos.currentPrice, 2)}
                      </td>
                      <td
                        className={`ssg-num px-3 py-3 text-right font-semibold ${
                          up ? 'ssg-up-text' : 'ssg-down-text'
                        }`}
                      >
                        {up ? '+' : ''}
                        {formatMoney(pos.unrealizedPnl, session.currency)}
                      </td>
                      <td
                        className={`ssg-num px-3 py-3 text-right font-semibold ${
                          up ? 'ssg-up-text' : 'ssg-down-text'
                        }`}
                      >
                        {up ? '+' : ''}
                        {pos.unrealizedPnlPct.toFixed(2)}%
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectStock(pos.stockId)}
                            className="ssg-btn cursor-pointer rounded-full border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-medium text-[#334155]"
                          >
                            看图
                          </button>
                          <button
                            type="button"
                            onClick={() => onQuickSell(pos.stockId)}
                            className="ssg-btn cursor-pointer rounded-full bg-emerald-500/12 px-2.5 py-1 text-[11px] font-semibold text-emerald-800"
                          >
                            卖出
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 2. 待成交委托 */}
      <section className="ssg-card overflow-hidden" aria-label="待成交委托">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-amber-600" />
            <h3 className="text-[15px] font-semibold text-[#1d1d1f]">
              待成交委托
              <span className="ssg-num ml-1.5 rounded-full bg-[#f1f5f9] px-2 py-0.5 text-[11px] font-medium text-[#5f6368]">
                {session.pendingOrders.length}
              </span>
            </h3>
          </div>
          {snapshot.reservedCash > 0 && (
            <span className="ssg-num text-[12px] text-[#5f6368]">
              预留现金 {formatMoney(snapshot.reservedCash, session.currency)}
            </span>
          )}
        </div>

        {session.pendingOrders.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-5 py-6 text-center">
            <p className="text-[13px] font-medium text-[#334155]">暂无待成交限价委托</p>
            <p className="max-w-sm text-[12px] text-[#7b8088]">
              在下单面板选择「限价单」可预设目标成交价；后续 K 线触及价格将全额成交。
            </p>
            <button
              type="button"
              onClick={onGuideToLimit}
              className="ssg-btn mt-1 min-h-[34px] cursor-pointer rounded-full border border-black/[0.1] bg-[#f8f9fc] px-4 text-[12px] font-medium text-[#1d1d1f] hover:bg-white"
            >
              切换到限价单
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-black/[0.05] bg-[#f8f9fc] text-[11px] font-medium text-[#5f6368]">
                  <th className="px-5 py-2.5">方向</th>
                  <th className="px-3 py-2.5">股票</th>
                  <th className="px-3 py-2.5 text-right">股数 / 预估金额</th>
                  <th className="px-3 py-2.5 text-right">委托价格</th>
                  <th className="px-3 py-2.5 text-right">挂单日期</th>
                  <th className="px-5 py-2.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {session.pendingOrders.map((ord) => (
                  <tr
                    key={ord.id}
                    className="border-b border-black/[0.04] last:border-b-0 hover:bg-[#f8f9fc]"
                  >
                    <td className="px-5 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          ord.side === 'buy'
                            ? 'bg-rose-500/12 text-rose-700'
                            : 'bg-emerald-500/12 text-emerald-800'
                        }`}
                      >
                        限价{ord.side === 'buy' ? '买入' : '卖出'}
                      </span>
                    </td>
                    <td className="px-3 py-3 font-medium text-[#1d1d1f]">{ord.stockName}</td>
                    <td className="ssg-num px-3 py-3 text-right">
                      <div>{ord.shares.toLocaleString('zh-CN')} 股</div>
                      <div className="text-[11px] text-[#7b8088]">
                        {formatMoney(ord.estimatedAmount, session.currency)}
                      </div>
                    </td>
                    <td className="ssg-num px-3 py-3 text-right font-semibold text-[#1d1d1f]">
                      {formatPrice(ord.limitPrice, 2)}
                    </td>
                    <td className="ssg-num px-3 py-3 text-right text-[#5f6368]">
                      {ord.createdDate}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => onCancelOrder(ord.id)}
                        className="ssg-btn inline-flex cursor-pointer items-center gap-1 rounded-full border border-rose-500/25 bg-rose-50 px-3 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
                      >
                        <X className="h-3 w-3" />
                        <span>取消</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 3. 最近成交 */}
      <section className="ssg-card overflow-hidden" aria-label="最近成交">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <ReceiptText className="h-4 w-4 text-[#334155]" />
            <h3 className="text-[15px] font-semibold text-[#1d1d1f]">
              最近成交
              <span className="ssg-num ml-1.5 rounded-full bg-[#f1f5f9] px-2 py-0.5 text-[11px] font-medium text-[#5f6368]">
                {session.trades.length}
              </span>
            </h3>
          </div>
          {snapshot.totalFeesPaid > 0 && (
            <span className="ssg-num text-[12px] text-[#5f6368]">
              累计手续费 {formatMoney(snapshot.totalFeesPaid, session.currency)}
            </span>
          )}
        </div>

        {session.trades.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-5 py-6 text-center">
            <p className="text-[13px] font-medium text-[#334155]">本局暂无成交记录</p>
            <p className="max-w-sm text-[12px] text-[#7b8088]">
              完成首笔模拟成交后，将在此展示时间、方向、成交量、成交价与模拟手续费。
            </p>
            <button
              type="button"
              onClick={onGuideToBuy}
              className="ssg-btn mt-1 min-h-[34px] cursor-pointer rounded-full border border-black/[0.1] bg-[#f8f9fc] px-4 text-[12px] font-medium text-[#1d1d1f] hover:bg-white"
            >
              选中股票去下单
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[660px] border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-black/[0.05] bg-[#f8f9fc] text-[11px] font-medium text-[#5f6368]">
                  <th className="px-5 py-2.5">时间</th>
                  <th className="px-3 py-2.5">方向</th>
                  <th className="px-3 py-2.5">股票</th>
                  <th className="px-3 py-2.5 text-right">成交量</th>
                  <th className="px-3 py-2.5 text-right">成交价</th>
                  <th className="px-3 py-2.5 text-right">模拟手续费</th>
                  <th className="px-5 py-2.5 text-right">已实现盈亏</th>
                </tr>
              </thead>
              <tbody>
                {session.trades.slice(0, 30).map((tr) => {
                  const hasPnl = typeof tr.realizedPnl === 'number';
                  const pnlUp = (tr.realizedPnl ?? 0) >= 0;
                  return (
                    <tr
                      key={tr.id}
                      className="border-b border-black/[0.04] last:border-b-0 hover:bg-[#f8f9fc]"
                    >
                      <td className="ssg-num px-5 py-2.5 text-[11.5px] text-[#5f6368]">
                        {tr.date}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            tr.side === 'buy'
                              ? 'bg-rose-500/12 text-rose-700'
                              : 'bg-emerald-500/12 text-emerald-800'
                          }`}
                        >
                          {tr.orderType === 'limit' ? '限价' : '市价'}
                          {tr.side === 'buy' ? '买入' : '卖出'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-medium text-[#1d1d1f]">{tr.stockName}</td>
                      <td className="ssg-num px-3 py-2.5 text-right">
                        {tr.shares.toLocaleString('zh-CN')} 股
                      </td>
                      <td className="ssg-num px-3 py-2.5 text-right">
                        {formatPrice(tr.price, 2)}
                      </td>
                      <td className="ssg-num px-3 py-2.5 text-right text-[#5f6368]">
                        {formatMoney(tr.fee, session.currency)}
                      </td>
                      <td
                        className={`ssg-num px-5 py-2.5 text-right font-semibold ${
                          hasPnl ? (pnlUp ? 'ssg-up-text' : 'ssg-down-text') : 'text-[#7b8088]'
                        }`}
                      >
                        {hasPnl
                          ? `${pnlUp ? '+' : ''}${formatMoney(tr.realizedPnl!, session.currency)}`
                          : '持仓变动'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 4. 模拟事件记录（仅无限模拟显示，历史模式严禁显示虚构新闻） */}
      {session.mode === 'infinite' && (
        <section className="ssg-card overflow-hidden" aria-label="模拟事件记录">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Newspaper className="h-4 w-4 text-amber-600" />
              <h3 className="text-[15px] font-semibold text-[#1d1d1f]">
                模拟事件记录
                <span className="ssg-num ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                  {session.events.length}
                </span>
              </h3>
            </div>
            <span className="text-[11px] font-medium text-amber-800">{SIM_EVENT_BADGE_TEXT}</span>
          </div>

          {session.events.length === 0 ? (
            <p className="px-5 py-6 text-center text-[12.5px] text-[#7b8088]">
              推进模拟交易日后，这里会持续记录财报、新品、供应链、政策、行业与宏观等模拟事件。
            </p>
          ) : (
            <div className="divide-y divide-black/[0.05]">
              {session.events.slice(0, 20).map((evt) => (
                <article key={evt.id} className="space-y-1.5 px-5 py-3.5 text-[12px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                          evt.phase === 'pending_reveal'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-[#f1f5f9] text-[#334155]'
                        }`}
                      >
                        {evt.phase === 'pending_reveal' ? '待揭晓' : '已揭晓'}
                      </span>
                      <span className="rounded-full bg-[#f8f9fc] px-2 py-0.5 text-[10.5px] text-[#5f6368]">
                        {evt.categoryLabel}
                      </span>
                      <span className="ssg-num text-[11px] text-[#7b8088]">
                        第 {evt.dayIndex + 1} 日 · {evt.date}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenEventToast(evt.id)}
                      className="ssg-btn inline-flex cursor-pointer items-center gap-0.5 text-[11px] font-medium text-[#0071e3]"
                    >
                      <span>查看详情</span>
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="font-semibold text-[#1d1d1f]">{evt.headline}</div>
                  {evt.phase === 'revealed' ? (
                    <div className="text-[#5f6368]">{evt.outcomeSummary}</div>
                  ) : (
                    <div className="text-amber-800">{evt.clue}</div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
