import { useEffect, useMemo, useState } from 'react';
import { Minus, Plus, AlertCircle, CheckCircle2 } from 'lucide-react';
import {
  calculateGameRuleFee,
  computeSharesFromAmount,
  getCurrentPriceAt,
  getLockedSellShares,
  getMaxBuyableShares,
  round2,
  validateBuyOrder,
  validateSellOrder,
} from '../engine/account';
import {
  currencySymbol,
  formatMoney,
  formatPrice,
  GAME_RULE_FEE_LABEL,
  type OrderType,
  type SessionState,
  type StockIdentity,
  type TradeSide,
} from '../engine/types';

export interface OrderPanelSignal {
  nonce: number;
  side?: TradeSide;
  orderType?: OrderType;
}

interface OrderPanelProps {
  session: SessionState;
  stock: StockIdentity;
  signal?: OrderPanelSignal | null;
  onPlaceOrder: (payload: {
    stockId: string;
    side: TradeSide;
    orderType: OrderType;
    shares: number;
    limitPrice?: number;
  }) => void;
}

export function OrderPanel({ session, stock, signal, onPlaceOrder }: OrderPanelProps) {
  const currentPrice = getCurrentPriceAt(
    session.barsByStockId,
    stock.id,
    session.revealedIndex
  );
  const pos = session.positions[stock.id];
  const heldShares = pos?.shares ?? 0;
  const lockedShares = getLockedSellShares(session.pendingOrders, stock.id);
  const availableShares = Math.max(0, heldShares - lockedShares);
  const sym = currencySymbol(session.currency);

  const [side, setSide] = useState<TradeSide>('buy');
  const [orderType, setOrderType] = useState<OrderType>('market');
  const [inputMode, setInputMode] = useState<'shares' | 'amount'>('shares');
  const [sharesInput, setSharesInput] = useState('100');
  const [amountInput, setAmountInput] = useState('10000');
  const [limitPriceInput, setLimitPriceInput] = useState(
    currentPrice > 0 ? currentPrice.toFixed(stock.precision) : ''
  );

  useEffect(() => {
    if (currentPrice > 0) {
      setLimitPriceInput(currentPrice.toFixed(stock.precision));
    }
  }, [stock.id, currentPrice, stock.precision]);

  useEffect(() => {
    if (!signal) return;
    if (signal.side) setSide(signal.side);
    if (signal.orderType) setOrderType(signal.orderType);
  }, [signal]);

  const parsedLimit = Number(limitPriceInput);
  const effectivePrice =
    orderType === 'limit' && Number.isFinite(parsedLimit) && parsedLimit > 0
      ? round2(parsedLimit)
      : currentPrice;

  const computedShares = useMemo(() => {
    if (inputMode === 'shares') {
      const n = Number(sharesInput);
      return Number.isFinite(n) ? n : NaN;
    }
    return computeSharesFromAmount({
      side,
      amount: Number(amountInput),
      price: effectivePrice,
      availableCash: session.cash,
      availableShares,
    });
  }, [inputMode, sharesInput, amountInput, side, effectivePrice, session.cash, availableShares]);

  const validIntShares =
    Number.isFinite(computedShares) && Number.isInteger(computedShares) && computedShares > 0
      ? computedShares
      : 0;

  const maxBuyShares = getMaxBuyableShares(session.cash, effectivePrice);
  const estAmount = round2(validIntShares * effectivePrice);
  const estFee = calculateGameRuleFee(estAmount);
  const estOutflow = round2(estAmount + estFee);
  const estInflow = Math.max(0, round2(estAmount - estFee));
  const nextCash = side === 'buy' ? round2(session.cash - estOutflow) : round2(session.cash + estInflow);

  const isImmediateLimit =
    orderType === 'limit' &&
    Number.isFinite(parsedLimit) &&
    parsedLimit > 0 &&
    ((side === 'buy' && parsedLimit >= currentPrice) ||
      (side === 'sell' && parsedLimit <= currentPrice));

  const validation = useMemo(() => {
    if (session.status !== 'active') return { valid: false, error: '本局已结束，请开启新局。' };
    if (inputMode === 'amount' && (!Number.isFinite(Number(amountInput)) || Number(amountInput) <= 0)) {
      return { valid: false, error: '请输入大于 0 的交易金额。' };
    }
    if (side === 'buy') {
      return validateBuyOrder(
        session,
        stock.id,
        computedShares,
        orderType === 'limit' ? parsedLimit : undefined
      );
    }
    return validateSellOrder(
      session,
      stock.id,
      computedShares,
      orderType === 'limit' ? parsedLimit : undefined
    );
  }, [session, stock.id, inputMode, amountInput, side, orderType, computedShares, parsedLimit]);

  const predictedPosition = useMemo(() => {
    if (validIntShares <= 0) return null;
    if (side === 'buy') {
      const nextShares = heldShares + validIntShares;
      const nextCost = round2((pos?.totalCost ?? 0) + estAmount + estFee);
      return {
        text: `${heldShares.toLocaleString('zh-CN')} → ${nextShares.toLocaleString('zh-CN')} 股`,
        sub: `预计均价 ${sym}${formatPrice(nextCost / nextShares, stock.precision)}`,
      };
    }
    const nextShares = Math.max(0, heldShares - validIntShares);
    return {
      text: `${heldShares.toLocaleString('zh-CN')} → ${nextShares.toLocaleString('zh-CN')} 股`,
      sub: nextShares === 0 ? '成交后清空该持仓' : `均价维持 ${sym}${formatPrice(pos?.avgCost ?? 0, stock.precision)}`,
    };
  }, [validIntShares, side, heldShares, pos, estAmount, estFee, sym, stock.precision]);

  const applyQuickRatio = (ratio: number) => {
    if (side === 'buy') {
      const budget = round2(session.cash * ratio);
      if (inputMode === 'shares') {
        setSharesInput(String(getMaxBuyableShares(budget, effectivePrice)));
      } else {
        setAmountInput(String(Math.floor(budget)));
      }
    } else {
      const shares = ratio >= 1 ? availableShares : Math.floor(availableShares * ratio);
      if (inputMode === 'shares') {
        setSharesInput(String(Math.max(0, shares)));
      } else {
        setAmountInput(String(Math.floor(shares * effectivePrice)));
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validation.valid || validIntShares <= 0) return;
    onPlaceOrder({
      stockId: stock.id,
      side,
      orderType,
      shares: validIntShares,
      limitPrice: orderType === 'limit' ? round2(parsedLimit) : undefined,
    });
  };

  return (
    <aside className="ssg-card flex flex-col p-4" aria-label="买入卖出下单面板">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <div className="text-[10px] font-medium tracking-wider text-[#7b8088] uppercase">
            CASH ORDER
          </div>
          <h2 className="text-[15.5px] font-semibold text-[#1d1d1f]">买入 / 卖出</h2>
        </div>
        <span className="rounded-full bg-[#f1f5f9] px-2 py-0.5 text-[10.5px] font-semibold text-[#334155]">
          纯现金 · 整股
        </span>
      </div>

      {/* 标的摘要 */}
      <div className="mb-3 flex items-center justify-between rounded-xl bg-[#f8f9fc] px-3 py-2 text-[12.5px]">
        <div className="min-w-0">
          <div className="truncate font-semibold text-[#1d1d1f]">{stock.name}</div>
          <div className="ssg-num text-[10.5px] text-[#7b8088]">{stock.code}</div>
        </div>
        <div className="ssg-num text-right font-semibold text-[#1d1d1f]">
          {currentPrice > 0 ? `${sym}${formatPrice(currentPrice, stock.precision)}` : '无有效价'}
        </div>
      </div>

      {/* 方向切换 */}
      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-black/[0.05] p-1" role="group" aria-label="买卖方向">
        <button
          type="button"
          onClick={() => setSide('buy')}
          className={`ssg-btn min-h-[38px] cursor-pointer rounded-xl text-[13px] font-semibold ${
            side === 'buy' ? 'bg-[#d9264e] text-white shadow-xs' : 'text-[#5f6368]'
          }`}
        >
          买入
        </button>
        <button
          type="button"
          onClick={() => setSide('sell')}
          className={`ssg-btn min-h-[38px] cursor-pointer rounded-xl text-[13px] font-semibold ${
            side === 'sell' ? 'bg-[#04875e] text-white shadow-xs' : 'text-[#5f6368]'
          }`}
        >
          卖出
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-3 space-y-3">
        {/* 委托类型 */}
        <div>
          <label htmlFor="ssg-order-type" className="mb-1 block text-[11.5px] font-medium text-[#5f6368]">
            委托类型
          </label>
          <select
            id="ssg-order-type"
            value={orderType}
            onChange={(e) => setOrderType(e.target.value as OrderType)}
            className="min-h-[38px] w-full rounded-xl border border-black/[0.11] bg-white px-3 text-[12.5px] text-[#1d1d1f]"
          >
            <option value="market">市价单 · 按当前模拟价格成交</option>
            <option value="limit">限价单 · 后续 K 线触价全额成交</option>
          </select>
        </div>

        {orderType === 'limit' && (
          <div>
            <div className="mb-1 flex items-center justify-between text-[11.5px]">
              <label htmlFor="ssg-limit-price" className="font-medium text-[#5f6368]">
                委托价格（{session.currency}）
              </label>
              <span className="ssg-num text-[#7b8088]">
                当前 {sym}{formatPrice(currentPrice, stock.precision)}
              </span>
            </div>
            <input
              id="ssg-limit-price"
              type="number"
              step="0.01"
              min="0.01"
              value={limitPriceInput}
              onChange={(e) => setLimitPriceInput(e.target.value)}
              className="ssg-num min-h-[38px] w-full rounded-xl border border-black/[0.11] bg-white px-3 text-[13.5px] font-semibold text-[#1d1d1f]"
            />
            <p className="mt-1 text-[10.5px] text-[#7b8088]">
              {isImmediateLimit
                ? '已满足即时成交条件，提交后将按当前价格成交。'
                : side === 'buy'
                  ? '挂单将预留现金（含预估手续费），允许随时取消。'
                  : '挂单将锁定对应股数，防止重复卖出，允许随时取消。'}
            </p>
          </div>
        )}

        {/* 按股数 / 按金额 */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11.5px] font-medium text-[#5f6368]">
              {inputMode === 'shares' ? '委托数量（整股）' : `委托金额（${session.currency}）`}
            </span>
            <div className="inline-flex rounded-full bg-black/[0.05] p-0.5 text-[10.5px]">
              <button
                type="button"
                onClick={() => setInputMode('shares')}
                className={`cursor-pointer rounded-full px-2 py-0.5 font-medium ${
                  inputMode === 'shares' ? 'bg-white text-[#1d1d1f] shadow-xs' : 'text-[#5f6368]'
                }`}
              >
                按股数
              </button>
              <button
                type="button"
                onClick={() => setInputMode('amount')}
                className={`cursor-pointer rounded-full px-2 py-0.5 font-medium ${
                  inputMode === 'amount' ? 'bg-white text-[#1d1d1f] shadow-xs' : 'text-[#5f6368]'
                }`}
              >
                按金额
              </button>
            </div>
          </div>

          {inputMode === 'shares' ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setSharesInput(String(Math.max(0, Math.floor(Number(sharesInput) || 0) - 100)))
                }
                aria-label="减少 100 股"
                className="ssg-btn inline-flex h-[40px] w-[40px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-black/[0.1] bg-white text-[#1d1d1f] hover:bg-[#f5f6fa]"
              >
                <Minus className="h-4 w-4" />
              </button>
              <input
                type="number"
                step="1"
                min="0"
                value={sharesInput}
                onChange={(e) => setSharesInput(e.target.value)}
                aria-label="下单整股数"
                className="ssg-num min-h-[40px] flex-1 rounded-xl border border-black/[0.11] bg-white px-2 text-center text-[15px] font-semibold text-[#1d1d1f]"
              />
              <button
                type="button"
                onClick={() =>
                  setSharesInput(String(Math.max(0, Math.floor(Number(sharesInput) || 0) + 100)))
                }
                aria-label="增加 100 股"
                className="ssg-btn inline-flex h-[40px] w-[40px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-black/[0.1] bg-white text-[#1d1d1f] hover:bg-[#f5f6fa]"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div>
              <input
                type="number"
                step="100"
                min="0"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                aria-label="下单金额"
                className="ssg-num min-h-[40px] w-full rounded-xl border border-black/[0.11] bg-white px-3 text-[15px] font-semibold text-[#1d1d1f]"
              />
              <p className="ssg-num mt-1 text-[11px] text-[#5f6368]">
                自动换算为 <strong>{validIntShares.toLocaleString('zh-CN')}</strong> 股整股
              </p>
            </div>
          )}

          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {[
              { label: '25%', ratio: 0.25 },
              { label: '50%', ratio: 0.5 },
              { label: side === 'buy' ? '最大可买' : '全部卖出', ratio: 1 },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => applyQuickRatio(item.ratio)}
                className="ssg-btn min-h-[32px] cursor-pointer rounded-lg border border-black/[0.08] bg-[#f8f9fc] text-[11.5px] font-medium text-[#334155] hover:bg-white"
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="ssg-num mt-1.5 flex items-center justify-between text-[11px] text-[#7b8088]">
            <span>
              {side === 'buy'
                ? `可买上限 ${maxBuyShares.toLocaleString('zh-CN')} 股`
                : `可卖股数 ${availableShares.toLocaleString('zh-CN')} 股`}
            </span>
            {side === 'sell' && lockedShares > 0 && <span>已锁 {lockedShares} 股</span>}
          </div>
        </div>

        {/* 下单前完整预览 */}
        <div className="space-y-1.5 rounded-2xl border border-black/[0.06] bg-[#f8f9fc] p-3 text-[11.5px]">
          <div className="flex justify-between">
            <span className="text-[#5f6368]">预估成交金额</span>
            <span className="ssg-num font-semibold text-[#1d1d1f]">
              {formatMoney(estAmount, session.currency)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#5f6368]">模拟手续费（游戏规则）</span>
            <span className="ssg-num font-medium text-[#334155]">
              {formatMoney(estFee, session.currency)}
            </span>
          </div>
          <div className="flex justify-between border-t border-black/[0.06] pt-1.5">
            <span className="text-[#5f6368]">
              {side === 'buy'
                ? orderType === 'limit' && !isImmediateLimit
                  ? '预计预留扣款'
                  : '预计总扣款'
                : '预计净收入'}
            </span>
            <span className="ssg-num font-semibold text-[#1d1d1f]">
              {formatMoney(side === 'buy' ? estOutflow : estInflow, session.currency)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#5f6368]">可用现金变化</span>
            <span className="ssg-num text-[#334155]">
              {formatMoney(session.cash, session.currency)} → {formatMoney(Math.max(0, nextCash), session.currency)}
            </span>
          </div>
          {predictedPosition && (
            <div className="border-t border-black/[0.06] pt-1.5">
              <div className="flex justify-between">
                <span className="text-[#5f6368]">成交后持仓</span>
                <span className="ssg-num font-semibold text-[#0071e3]">{predictedPosition.text}</span>
              </div>
              <div className="ssg-num mt-0.5 text-right text-[10.5px] text-[#7b8088]">
                {predictedPosition.sub}
              </div>
            </div>
          )}
          <div className="pt-1 text-[10px] leading-snug text-[#7b8088]">{GAME_RULE_FEE_LABEL}</div>
        </div>

        {!validation.valid && validation.error && (
          <div className="flex items-start gap-1.5 rounded-xl bg-rose-50 px-3 py-2 text-[11.5px] text-rose-700">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{validation.error}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={!validation.valid || validIntShares <= 0}
          className={`ssg-btn min-h-[42px] w-full cursor-pointer rounded-full text-[13.5px] font-semibold text-white ${
            side === 'buy' ? 'bg-[#d9264e] hover:bg-[#be1e42]' : 'bg-[#04875e] hover:bg-[#036c4b]'
          }`}
        >
          {orderType === 'limit' && !isImmediateLimit
            ? `提交限价${side === 'buy' ? '买单' : '卖单'}`
            : `确认${side === 'buy' ? '买入' : '卖出'}${validIntShares > 0 ? ` ${validIntShares} 股` : ''}`}
        </button>

        {session.lastNotice && (
          <div
            className={`flex items-start gap-1.5 rounded-xl px-3 py-2 text-[11.5px] leading-snug ${
              session.lastNotice.kind === 'error'
                ? 'bg-rose-50 text-rose-700'
                : session.lastNotice.kind === 'success'
                  ? 'bg-emerald-50 text-emerald-800'
                  : session.lastNotice.kind === 'event'
                    ? 'bg-amber-50 text-amber-900'
                    : 'bg-[#f5f6fa] text-[#334155]'
            }`}
          >
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-80" />
            <span>{session.lastNotice.message}</span>
          </div>
        )}
      </form>
    </aside>
  );
}
