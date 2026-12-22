import {
  GAME_RULE_FEE_RATE,
  GAME_RULE_MIN_FEE,
  type AccountSnapshot,
  type DailyBar,
  type OrderValidationResult,
  type PendingOrder,
  type Position,
  type PositionSummary,
  type SessionState,
  type SessionSummary,
  type TradeRecord,
  type TradeSide,
} from './types';

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** 固定游戏规则模拟手续费（不冒充任何交易所真实费率） */
export function calculateGameRuleFee(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.max(GAME_RULE_MIN_FEE, round2(amount * GAME_RULE_FEE_RATE));
}

export function getBarAtIndex(
  barsByStockId: Record<string, DailyBar[]>,
  stockId: string,
  index: number
): DailyBar | undefined {
  const bars = barsByStockId[stockId];
  if (!bars || bars.length === 0) return undefined;
  const clamped = Math.max(0, Math.min(bars.length - 1, index));
  return bars[clamped];
}

export function getCurrentPriceAt(
  barsByStockId: Record<string, DailyBar[]>,
  stockId: string,
  index: number
): number {
  return getBarAtIndex(barsByStockId, stockId, index)?.close ?? 0;
}

export function getDayChangePctAt(
  barsByStockId: Record<string, DailyBar[]>,
  stockId: string,
  index: number
): number {
  const bars = barsByStockId[stockId];
  if (!bars || bars.length === 0) return 0;
  const curIdx = Math.max(0, Math.min(bars.length - 1, index));
  const cur = bars[curIdx].close;
  const prev = bars[Math.max(0, curIdx - 1)].close;
  if (prev <= 0) return 0;
  return ((cur - prev) / prev) * 100;
}

export function getReservedCash(pendingOrders: PendingOrder[]): number {
  return round2(
    pendingOrders.reduce(
      (sum, ord) => (ord.side === 'buy' ? sum + (ord.reservedCash || 0) : sum),
      0
    )
  );
}

export function getLockedSellShares(pendingOrders: PendingOrder[], stockId: string): number {
  return pendingOrders.reduce(
    (sum, ord) => (ord.side === 'sell' && ord.stockId === stockId ? sum + ord.shares : sum),
    0
  );
}

export function getMaxBuyableShares(cash: number, price: number): number {
  if (!Number.isFinite(cash) || !Number.isFinite(price) || cash <= 0 || price <= 0) return 0;
  let shares = Math.floor((cash + 1e-6) / price);
  while (shares > 0) {
    const amount = round2(shares * price);
    const fee = calculateGameRuleFee(amount);
    if (round2(amount + fee) <= round2(cash) + 1e-6) return shares;
    shares -= 1;
  }
  return 0;
}

export function computeSharesFromAmount(params: {
  side: TradeSide;
  amount: number;
  price: number;
  availableCash: number;
  availableShares: number;
}): number {
  const { side, amount, price, availableCash, availableShares } = params;
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(price) || price <= 0) return 0;
  if (side === 'buy') {
    return getMaxBuyableShares(Math.min(amount, availableCash), price);
  }
  return Math.max(0, Math.min(availableShares, Math.floor((amount + 1e-6) / price)));
}

export function validateBuyOrder(
  state: Pick<SessionState, 'status' | 'stocks' | 'barsByStockId' | 'revealedIndex' | 'cash'>,
  stockId: string,
  rawShares: number,
  overridePrice?: number
): OrderValidationResult {
  if (state.status !== 'active') {
    return { valid: false, error: '当前对局已结束，请重新开局或创建新分支。' };
  }
  const stock = state.stocks.find((s) => s.id === stockId);
  if (!stock) {
    return { valid: false, error: '未找到所选股票。' };
  }
  if (!Number.isFinite(rawShares) || !Number.isInteger(rawShares) || rawShares <= 0) {
    return { valid: false, error: '买入数量必须是大于 0 的整股数。' };
  }
  const price =
    overridePrice !== undefined
      ? round2(overridePrice)
      : getCurrentPriceAt(state.barsByStockId, stockId, state.revealedIndex);
  if (!Number.isFinite(price) || price <= 0) {
    return { valid: false, error: '当前价格非正数或不可用，无法下单（可能是前复权负价区间）。' };
  }
  const amount = round2(rawShares * price);
  const fee = calculateGameRuleFee(amount);
  const totalCost = round2(amount + fee);
  if (totalCost > round2(state.cash) + 1e-6) {
    const maxShares = getMaxBuyableShares(state.cash, price);
    return {
      valid: false,
      error: `可用现金不足（含模拟手续费 ${fee.toFixed(2)}）：最多可买 ${maxShares.toLocaleString('zh-CN')} 股。`,
    };
  }
  return { valid: true, shares: rawShares, price, amount, fee, totalCost };
}

export function validateSellOrder(
  state: Pick<SessionState, 'status' | 'stocks' | 'barsByStockId' | 'revealedIndex' | 'positions' | 'pendingOrders'>,
  stockId: string,
  rawShares: number,
  overridePrice?: number
): OrderValidationResult {
  if (state.status !== 'active') {
    return { valid: false, error: '当前对局已结束，请重新开局或创建新分支。' };
  }
  const stock = state.stocks.find((s) => s.id === stockId);
  if (!stock) {
    return { valid: false, error: '未找到所选股票。' };
  }
  if (!Number.isFinite(rawShares) || !Number.isInteger(rawShares) || rawShares <= 0) {
    return { valid: false, error: '卖出数量必须是大于 0 的整股数。' };
  }
  const held = state.positions[stockId]?.shares ?? 0;
  const locked = getLockedSellShares(state.pendingOrders, stockId);
  const available = Math.max(0, held - locked);
  if (held <= 0) {
    return { valid: false, error: `当前未持有 ${stock.name}，不允许无持仓卖出。` };
  }
  if (available <= 0) {
    return { valid: false, error: `${stock.name} 全部股数已被待成交卖单锁定。` };
  }
  if (rawShares > available) {
    return {
      valid: false,
      error: `可卖股数不足：当前最多可卖 ${available.toLocaleString('zh-CN')} 股。`,
    };
  }
  const price =
    overridePrice !== undefined
      ? round2(overridePrice)
      : getCurrentPriceAt(state.barsByStockId, stockId, state.revealedIndex);
  if (!Number.isFinite(price) || price <= 0) {
    return { valid: false, error: '当前价格无效，无法下单。' };
  }
  const amount = round2(rawShares * price);
  const fee = calculateGameRuleFee(amount);
  const netProceeds = Math.max(0, round2(amount - fee));
  return { valid: true, shares: rawShares, price, amount, fee, netProceeds };
}

export function applyBuyFill(
  positions: Record<string, Position>,
  stockId: string,
  shares: number,
  amount: number,
  fee: number
): Record<string, Position> {
  const prev = positions[stockId];
  const nextShares = (prev?.shares ?? 0) + shares;
  const nextTotalCost = round2((prev?.totalCost ?? 0) + amount + fee);
  return {
    ...positions,
    [stockId]: {
      stockId,
      shares: nextShares,
      avgCost: round2(nextTotalCost / nextShares),
      totalCost: nextTotalCost,
    },
  };
}

export function applySellFill(
  positions: Record<string, Position>,
  stockId: string,
  shares: number,
  amount: number,
  fee: number
): { positions: Record<string, Position>; realizedPnl: number } {
  const prev = positions[stockId];
  if (!prev || prev.shares <= 0) return { positions, realizedPnl: 0 };
  const soldCost = round2((prev.totalCost * shares) / prev.shares);
  const netProceeds = Math.max(0, round2(amount - fee));
  const realizedPnl = round2(netProceeds - soldCost);
  const remainShares = prev.shares - shares;
  const nextPositions = { ...positions };
  if (remainShares <= 0) {
    delete nextPositions[stockId];
  } else {
    const remainCost = Math.max(0, round2(prev.totalCost - soldCost));
    nextPositions[stockId] = {
      stockId,
      shares: remainShares,
      avgCost: round2(remainCost / remainShares),
      totalCost: remainCost,
    };
  }
  return { positions: nextPositions, realizedPnl };
}

/** 撮合当日触及限价的挂单（全额成交，不做部分成交） */
export function matchPendingOrdersAtDay(params: {
  pendingOrders: PendingOrder[];
  positions: Record<string, Position>;
  cash: number;
  trades: TradeRecord[];
  barsByStockId: Record<string, DailyBar[]>;
  dayIndex: number;
  now: number;
}): {
  pendingOrders: PendingOrder[];
  positions: Record<string, Position>;
  cash: number;
  trades: TradeRecord[];
  filledMessages: string[];
  filledCount: number;
} {
  let cash = params.cash;
  let positions = params.positions;
  let trades = params.trades;
  const remaining: PendingOrder[] = [];
  const filledMessages: string[] = [];
  let filledCount = 0;

  // 按挂单先后顺序撮合
  const chronological = [...params.pendingOrders].reverse();
  for (const ord of chronological) {
    const bar = getBarAtIndex(params.barsByStockId, ord.stockId, params.dayIndex);
    if (!bar) {
      remaining.push(ord);
      continue;
    }

    if (ord.side === 'buy' && bar.low <= ord.limitPrice) {
      const fillPrice = round2(bar.open <= ord.limitPrice ? bar.open : ord.limitPrice);
      const amount = round2(ord.shares * fillPrice);
      const fee = calculateGameRuleFee(amount);
      const actualCost = round2(amount + fee);
      const refund = round2(ord.reservedCash - actualCost);
      cash = round2(cash + refund);
      positions = applyBuyFill(positions, ord.stockId, ord.shares, amount, fee);
      trades = [
        {
          id: `tr-${trades.length + 1}-${params.now + filledCount}`,
          dayIndex: params.dayIndex,
          date: bar.date,
          stockId: ord.stockId,
          stockCode: ord.stockCode,
          stockName: ord.stockName,
          side: 'buy',
          orderType: 'limit',
          shares: ord.shares,
          price: fillPrice,
          amount,
          fee,
        },
        ...trades,
      ];
      filledMessages.push(`限价买入成交：${ord.stockName} ${ord.shares} 股 @ ${fillPrice.toFixed(2)}`);
      filledCount += 1;
    } else if (ord.side === 'sell' && bar.high >= ord.limitPrice) {
      const fillPrice = round2(bar.open >= ord.limitPrice ? bar.open : ord.limitPrice);
      const amount = round2(ord.shares * fillPrice);
      const fee = calculateGameRuleFee(amount);
      const netProceeds = Math.max(0, round2(amount - fee));
      const res = applySellFill(positions, ord.stockId, ord.shares, amount, fee);
      positions = res.positions;
      cash = round2(cash + netProceeds);
      trades = [
        {
          id: `tr-${trades.length + 1}-${params.now + filledCount}`,
          dayIndex: params.dayIndex,
          date: bar.date,
          stockId: ord.stockId,
          stockCode: ord.stockCode,
          stockName: ord.stockName,
          side: 'sell',
          orderType: 'limit',
          shares: ord.shares,
          price: fillPrice,
          amount,
          fee,
          realizedPnl: res.realizedPnl,
        },
        ...trades,
      ];
      filledMessages.push(`限价卖出成交：${ord.stockName} ${ord.shares} 股 @ ${fillPrice.toFixed(2)}`);
      filledCount += 1;
    } else {
      remaining.push(ord);
    }
  }

  return {
    pendingOrders: remaining.reverse(),
    positions,
    cash,
    trades,
    filledMessages,
    filledCount,
  };
}

/** 始终依据真实交易进度 revealedIndex 计算账户快照（不受回看滑杆 viewIndex 影响） */
export function computeAccountSnapshot(
  state: Pick<
    SessionState,
    'currency' | 'initialCash' | 'cash' | 'positions' | 'pendingOrders' | 'trades' | 'stocks' | 'barsByStockId' | 'revealedIndex'
  >
): AccountSnapshot {
  const cash = round2(state.cash);
  const reservedCash = getReservedCash(state.pendingOrders);
  let marketValue = 0;
  let unrealizedPnl = 0;
  const rows: PositionSummary[] = [];

  for (const stock of state.stocks) {
    const pos = state.positions[stock.id];
    if (!pos || pos.shares <= 0) continue;
    const currentPrice = getCurrentPriceAt(state.barsByStockId, stock.id, state.revealedIndex);
    const lockedShares = getLockedSellShares(state.pendingOrders, stock.id);
    const availableShares = Math.max(0, pos.shares - lockedShares);
    const mv = round2(pos.shares * currentPrice);
    const costBasis = round2(pos.totalCost);
    const uPnl = round2(mv - costBasis);
    const uPnlPct = costBasis > 0 ? (uPnl / costBasis) * 100 : 0;
    marketValue = round2(marketValue + mv);
    unrealizedPnl = round2(unrealizedPnl + uPnl);
    rows.push({
      stockId: stock.id,
      stockCode: stock.code,
      stockName: stock.name,
      sector: stock.sector,
      shares: pos.shares,
      availableShares,
      lockedShares,
      avgCost: pos.avgCost,
      currentPrice,
      marketValue: mv,
      unrealizedPnl: uPnl,
      unrealizedPnlPct: uPnlPct,
      weightPct: 0,
    });
  }

  const totalAssets = round2(cash + reservedCash + marketValue);
  const totalPnl = round2(totalAssets - state.initialCash);
  const totalReturnPct = state.initialCash > 0 ? (totalPnl / state.initialCash) * 100 : 0;
  const realizedPnl = round2(state.trades.reduce((s, t) => s + (t.realizedPnl ?? 0), 0));
  const totalFeesPaid = round2(state.trades.reduce((s, t) => s + (t.fee ?? 0), 0));

  for (const row of rows) {
    row.weightPct = totalAssets > 0 ? (row.marketValue / totalAssets) * 100 : 0;
  }

  return {
    currency: state.currency,
    initialCash: state.initialCash,
    cash,
    reservedCash,
    marketValue,
    totalAssets,
    totalPnl,
    totalReturnPct,
    realizedPnl,
    unrealizedPnl,
    totalFeesPaid,
    positions: rows,
  };
}

export function buildSessionSummary(state: SessionState): SessionSummary {
  const snap = computeAccountSnapshot(state);
  const firstStock = state.stocks[0];
  const bars = firstStock ? state.barsByStockId[firstStock.id] ?? [] : [];
  const startDate = bars[0]?.date ?? '';
  const endDate = bars[Math.min(bars.length - 1, state.revealedIndex)]?.date ?? startDate;
  return {
    sessionId: state.sessionId,
    mode: state.mode,
    currency: state.currency,
    durationDays: state.revealedIndex + 1,
    startDate,
    endDate,
    initialCash: state.initialCash,
    finalAssets: snap.totalAssets,
    totalPnl: snap.totalPnl,
    totalReturnPct: snap.totalReturnPct,
    realizedPnl: snap.realizedPnl,
    unrealizedPnl: snap.unrealizedPnl,
    totalFeesPaid: snap.totalFeesPaid,
    tradeCount: state.trades.length,
    milestoneAchieved: Boolean(state.milestone.achievedDayIndex !== undefined),
    equityCurve: state.equityCurve,
    majorEvents: state.events.filter((e) => e.phase === 'revealed'),
    trades: state.trades,
  };
}
