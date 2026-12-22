import { describe, expect, it } from 'vitest';
import {
  calculateGameRuleFee,
  computeAccountSnapshot,
  computeSharesFromAmount,
  getCurrentPriceAt,
  validateBuyOrder,
  validateSellOrder,
} from '../src/engine/account';
import { createHistoricalSession, sessionReducer } from '../src/engine/sessionReducer';
import type { HistoricalStockSeries } from '../src/engine/types';

function makeSeries(): HistoricalStockSeries {
  return {
    stock: {
      id: 'csv-TEST.0001',
      code: '0001',
      name: '测试股份',
      exchange: '模拟校验市场',
      sector: '测试',
      currency: 'CNY',
      precision: 2,
      sourceLabel: '用户导入数据',
      sourceKind: 'user-csv',
      availableStartDate: '2026-01-02',
      availableEndDate: '2026-01-07',
      totalTradingDays: 4,
      hasVolume: true,
    },
    bars: [
      { date: '2026-01-02', open: 100, high: 101, low: 99, close: 100, volume: 1000 },
      { date: '2026-01-05', open: 100, high: 102, low: 94, close: 96, volume: 1200 },
      { date: '2026-01-06', open: 96, high: 112, low: 95, close: 110, volume: 1500 },
      { date: '2026-01-07', open: 110, high: 115, low: 108, close: 112, volume: 1600 },
    ],
    warnings: [],
  };
}

describe('纯现金整股账户、限价委托与资金锁定', () => {
  it('市价买入/卖出与固定游戏规则手续费守恒，禁止负现金/超卖/做空', () => {
    const series = makeSeries();
    let state = createHistoricalSession([series], series.stock.id, 100000, 0);
    const sid = series.stock.id;
    const price = getCurrentPriceAt(state.barsByStockId, sid, 0); // 100

    expect(calculateGameRuleFee(10000)).toBe(5);
    expect(calculateGameRuleFee(500)).toBe(1);

    // 非法数量 / 超现金 / 无持仓卖出
    expect(validateBuyOrder(state, sid, 0).valid).toBe(false);
    expect(validateBuyOrder(state, sid, 1.5).valid).toBe(false);
    expect(validateBuyOrder(state, sid, 2000).valid).toBe(false);
    expect(validateSellOrder(state, sid, 10).valid).toBe(false);

    // 按金额换算整股
    const maxFromAmt = computeSharesFromAmount({
      side: 'buy',
      amount: 20000,
      price,
      availableCash: state.cash,
      availableShares: 0,
    });
    expect(Number.isInteger(maxFromAmt)).toBe(true);
    expect(maxFromAmt * price + calculateGameRuleFee(maxFromAmt * price)).toBeLessThanOrEqual(20000);

    // 市价买入 100 股 @ 100
    state = sessionReducer(state, {
      type: 'PLACE_ORDER',
      stockId: sid,
      side: 'buy',
      orderType: 'market',
      shares: 100,
      now: 1,
    });
    expect(state.cash).toBeCloseTo(100000 - 10000 - 5, 2);
    expect(state.positions[sid].shares).toBe(100);

    // 推进到第 3 天（价格 110）并卖出 100 股
    state = sessionReducer(state, { type: 'STEP_NEXT', now: 2 });
    state = sessionReducer(state, { type: 'STEP_NEXT', now: 3 });
    expect(getCurrentPriceAt(state.barsByStockId, sid, state.revealedIndex)).toBe(110);

    state = sessionReducer(state, {
      type: 'PLACE_ORDER',
      stockId: sid,
      side: 'sell',
      orderType: 'market',
      shares: 100,
      now: 4,
    });
    const sellFee = calculateGameRuleFee(11000);
    const snap = computeAccountSnapshot(state);
    expect(snap.positions.length).toBe(0);
    expect(snap.realizedPnl).toBeCloseTo(11000 - sellFee - 10005, 2);
    expect(snap.totalAssets).toBeCloseTo(100000 + snap.realizedPnl, 2);
  });

  it('限价买单预留现金、限价卖单锁定股数、触价全额成交、取消释放资金', () => {
    const series = makeSeries();
    let state = createHistoricalSession([series], series.stock.id, 100000, 0);
    const sid = series.stock.id;

    // 挂限价买单 100 股 @ 95（当日价 100）
    state = sessionReducer(state, {
      type: 'PLACE_ORDER',
      stockId: sid,
      side: 'buy',
      orderType: 'limit',
      shares: 100,
      limitPrice: 95,
      now: 10,
    });
    expect(state.pendingOrders.length).toBe(1);
    const reserved = state.pendingOrders[0].reservedCash;
    expect(state.cash).toBeCloseTo(100000 - reserved, 2);
    expect(computeAccountSnapshot(state).totalAssets).toBeCloseTo(100000, 2);

    // 取消后全额退还
    const cancelled = sessionReducer(state, {
      type: 'CANCEL_ORDER',
      orderId: state.pendingOrders[0].id,
      now: 11,
    });
    expect(cancelled.pendingOrders.length).toBe(0);
    expect(cancelled.cash).toBeCloseTo(100000, 2);

    // 推进到第 2 天（low=94 <= 95）触发全额成交
    state = sessionReducer(state, { type: 'STEP_NEXT', now: 12 });
    expect(state.pendingOrders.length).toBe(0);
    expect(state.positions[sid].shares).toBe(100);
    expect(state.trades[0].price).toBe(95);

    // 挂限价卖单锁定全部 100 股 @ 110 -> 阻止重复卖出
    state = sessionReducer(state, {
      type: 'PLACE_ORDER',
      stockId: sid,
      side: 'sell',
      orderType: 'limit',
      shares: 100,
      limitPrice: 110,
      now: 13,
    });
    expect(validateSellOrder(state, sid, 1).valid).toBe(false);

    // 推进到第 3 天（high=112 >= 110）触发限价卖出
    state = sessionReducer(state, { type: 'STEP_NEXT', now: 14 });
    expect(state.pendingOrders.length).toBe(0);
    expect(state.positions[sid]).toBeUndefined();
    expect(state.trades[0].side).toBe('sell');
  });
});
