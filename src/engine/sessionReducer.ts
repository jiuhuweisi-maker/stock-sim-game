import {
  applyBuyFill,
  applySellFill,
  computeAccountSnapshot,
  getBarAtIndex,
  getCurrentPriceAt,
  getReservedCash,
  matchPendingOrdersAtDay,
  round2,
  validateBuyOrder,
  validateSellOrder,
} from './account';
import {
  createInitialInfiniteStocksAndBars,
  generateNextDailyBar,
  maybeGeneratePendingEvent,
  nextTradingDate,
} from './infiniteEngine';
import { createStatefulRng } from './prng';
import {
  DEFAULT_INITIAL_CASH,
  type CurrencyCode,
  type DailyBar,
  type EquitySnapshot,
  type EventStockOutcome,
  type HistoricalStockSeries,
  type InfiniteSimEvent,
  type OrderType,
  type PendingOrder,
  type RevealFeedback,
  type SessionState,
  type StockIdentity,
  type TradeRecord,
  type TradeSide,
} from './types';

function makeSessionId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function buildEquitySnapshot(state: SessionState): EquitySnapshot {
  const snap = computeAccountSnapshot(state);
  const firstStock = state.stocks[0];
  const bar = firstStock ? getBarAtIndex(state.barsByStockId, firstStock.id, state.revealedIndex) : undefined;
  return {
    dayIndex: state.revealedIndex,
    date: bar?.date ?? '',
    totalAssets: snap.totalAssets,
    cash: snap.cash,
    reservedCash: snap.reservedCash,
    marketValue: snap.marketValue,
    returnPct: snap.totalReturnPct,
  };
}

function upsertEquityCurve(state: SessionState): EquitySnapshot[] {
  const curve = [...state.equityCurve];
  const next = buildEquitySnapshot(state);
  if (curve.length > 0 && curve[curve.length - 1].dayIndex === state.revealedIndex) {
    curve[curve.length - 1] = next;
  } else {
    curve.push(next);
  }
  return curve;
}

export function createInfiniteSession(params?: {
  seed?: string;
  currency?: CurrencyCode;
  initialCash?: number;
  targetReturnPct?: number;
}): SessionState {
  const seed = params?.seed?.trim() || `INF-${Math.floor(1000 + Math.random() * 9000)}`;
  const currency = params?.currency ?? 'CNY';
  const initialCash = params?.initialCash ?? DEFAULT_INITIAL_CASH;
  const { stocks, barsByStockId, rngState } = createInitialInfiniteStocksAndBars(seed, currency, 18);
  const revealedIndex = (barsByStockId[stocks[0].id]?.length ?? 1) - 1;
  const nowIso = new Date().toISOString();

  const state: SessionState = {
    sessionId: makeSessionId('inf'),
    title: `无限模拟 · ${seed}`,
    mode: 'infinite',
    status: 'active',
    currency,
    initialCash,
    seed,
    rngState,
    revealedIndex,
    viewIndex: revealedIndex,
    totalAvailableDays: null,
    selectedStockId: stocks[0].id,
    stocks,
    barsByStockId,
    cash: initialCash,
    positions: {},
    pendingOrders: [],
    trades: [],
    equityCurve: [],
    events: [],
    activeEventToastId: null,
    lastFeedback: null,
    lastNotice: {
      kind: 'info',
      message: '已开启无限模拟：价格与事件均为虚构，可按需持续推进任意天数。',
      timestamp: Date.now(),
    },
    milestone: {
      enabled: true,
      targetReturnPct: params?.targetReturnPct ?? 15,
    },
    storageError: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  state.equityCurve = [buildEquitySnapshot(state)];
  return state;
}

export function createHistoricalSession(
  seriesList: HistoricalStockSeries[],
  selectedStockId?: string,
  initialCash = DEFAULT_INITIAL_CASH,
  startRevealedIndex?: number
): SessionState {
  if (seriesList.length === 0) {
    throw new Error('需要至少一只已导入或已验证的历史股票。');
  }
  const primary =
    seriesList.find((s) => s.stock.id === selectedStockId) ?? seriesList[0];
  const currency = primary.stock.currency;
  // 严格保证单局单币种，避免混币计算
  const compatibleSeries = seriesList.filter((s) => s.stock.currency === currency);
  const stocks = compatibleSeries.map((s) => s.stock);
  const barsByStockId: Record<string, DailyBar[]> = {};
  let maxLen = 0;
  for (const item of compatibleSeries) {
    barsByStockId[item.stock.id] = item.bars;
    maxLen = Math.max(maxLen, item.bars.length);
  }
  const primaryLen = primary.bars.length;
  const defaultReveal = Math.min(primaryLen - 1, Math.max(0, Math.min(30, Math.floor(primaryLen * 0.2))));
  const revealedIndex =
    typeof startRevealedIndex === 'number'
      ? Math.max(0, Math.min(primaryLen - 1, startRevealedIndex))
      : defaultReveal;
  const nowIso = new Date().toISOString();

  const state: SessionState = {
    sessionId: makeSessionId('hist'),
    title: `历史回放 · ${primary.stock.name}`,
    mode: 'historical',
    status: revealedIndex >= primaryLen - 1 ? 'finished' : 'active',
    currency,
    initialCash,
    seed: primary.stock.id,
    rngState: 0,
    revealedIndex,
    viewIndex: revealedIndex,
    totalAvailableDays: maxLen,
    selectedStockId: primary.stock.id,
    stocks,
    barsByStockId,
    cash: initialCash,
    positions: {},
    pendingOrders: [],
    trades: [],
    equityCurve: [],
    events: [], // 历史模式严禁叠加虚假新闻
    activeEventToastId: null,
    lastFeedback: null,
    lastNotice: {
      kind: 'info',
      message: `已加载 ${primary.stock.name}（${primary.stock.sourceLabel}），共 ${primaryLen} 个真实交易日；未来行情已隐藏。`,
      timestamp: Date.now(),
    },
    milestone: {
      enabled: false,
      targetReturnPct: 10,
    },
    storageError: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  state.equityCurve = [buildEquitySnapshot(state)];
  return state;
}

/** 从过去回放位置创建独立新分支（绝不静默覆盖原局） */
export function createBranchFromView(original: SessionState): SessionState {
  const cutIndex = Math.max(0, Math.min(original.revealedIndex, original.viewIndex));
  const barsByStockId: Record<string, DailyBar[]> = {};
  for (const [id, bars] of Object.entries(original.barsByStockId)) {
    barsByStockId[id] =
      original.mode === 'infinite' ? bars.slice(0, cutIndex + 1) : [...bars];
  }
  const refDate =
    getBarAtIndex(barsByStockId, original.selectedStockId, cutIndex)?.date ?? '';
  const nowIso = new Date().toISOString();

  const branch: SessionState = {
    ...original,
    sessionId: makeSessionId('branch'),
    title: `${original.title}（分支）`,
    status: 'active',
    revealedIndex: cutIndex,
    viewIndex: cutIndex,
    barsByStockId,
    cash: original.initialCash,
    positions: {},
    pendingOrders: [],
    trades: [],
    equityCurve: [],
    events: original.events.filter((e) => e.dayIndex <= cutIndex),
    activeEventToastId: null,
    lastFeedback: null,
    lastNotice: {
      kind: 'info',
      message: `已从第 ${cutIndex + 1} 日（${refDate}）创建独立分支新局，原局保持不变。`,
      timestamp: Date.now(),
    },
    branchFrom: {
      parentSessionId: original.sessionId,
      branchDayIndex: cutIndex,
      branchDate: refDate,
    },
    storageError: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  branch.equityCurve = [buildEquitySnapshot(branch)];
  return branch;
}

export type SessionAction =
  | { type: 'REPLACE_SESSION'; session: SessionState }
  | { type: 'SELECT_STOCK'; stockId: string }
  | { type: 'SET_VIEW_INDEX'; index: number }
  | { type: 'RETURN_TO_CURRENT' }
  | { type: 'STEP_NEXT'; now?: number }
  | {
      type: 'PLACE_ORDER';
      stockId: string;
      side: TradeSide;
      orderType: OrderType;
      shares: number;
      limitPrice?: number;
      now?: number;
    }
  | { type: 'CANCEL_ORDER'; orderId: string; now?: number }
  | { type: 'ADD_CUSTOM_STOCK'; stock: StockIdentity; bars: DailyBar[]; now?: number }
  | { type: 'DISMISS_EVENT_TOAST'; eventId: string }
  | { type: 'OPEN_EVENT_TOAST'; eventId: string }
  | { type: 'SET_MILESTONE'; enabled: boolean; targetReturnPct: number }
  | { type: 'FINISH_SESSION'; now?: number }
  | { type: 'SET_STORAGE_ERROR'; error: string | null };

function checkMilestoneUpdate(state: SessionState): SessionState {
  if (
    state.mode !== 'infinite' ||
    !state.milestone.enabled ||
    state.milestone.achievedDayIndex !== undefined
  ) {
    return state;
  }
  const snap = computeAccountSnapshot(state);
  if (snap.totalReturnPct >= state.milestone.targetReturnPct) {
    const bar = getBarAtIndex(state.barsByStockId, state.selectedStockId, state.revealedIndex);
    return {
      ...state,
      milestone: {
        ...state.milestone,
        achievedDayIndex: state.revealedIndex,
        achievedDate: bar?.date ?? '',
      },
    };
  }
  return state;
}

export function sessionReducer(state: SessionState, action: SessionAction): SessionState {
  switch (action.type) {
    case 'REPLACE_SESSION':
      return action.session;

    case 'SELECT_STOCK': {
      if (!state.stocks.some((s) => s.id === action.stockId)) return state;
      return {
        ...state,
        selectedStockId: action.stockId,
      };
    }

    case 'SET_VIEW_INDEX': {
      // 严格规则：拖动时间轴只改变查看位置，绝不泄露未来、不改持仓、不下单
      const clamped = Math.max(0, Math.min(state.revealedIndex, Math.floor(action.index)));
      if (clamped === state.viewIndex) return state;
      return {
        ...state,
        viewIndex: clamped,
      };
    }

    case 'RETURN_TO_CURRENT':
      return {
        ...state,
        viewIndex: state.revealedIndex,
      };

    case 'SET_STORAGE_ERROR':
      return {
        ...state,
        storageError: action.error,
      };

    case 'DISMISS_EVENT_TOAST':
      return {
        ...state,
        activeEventToastId:
          state.activeEventToastId === action.eventId ? null : state.activeEventToastId,
      };

    case 'OPEN_EVENT_TOAST': {
      const exists = state.events.some((e) => e.id === action.eventId);
      if (!exists) return state;
      return { ...state, activeEventToastId: action.eventId };
    }

    case 'SET_MILESTONE':
      return {
        ...state,
        milestone: {
          enabled: action.enabled,
          targetReturnPct: Math.max(1, Math.min(500, Math.round(action.targetReturnPct))),
          achievedDayIndex:
            action.targetReturnPct === state.milestone.targetReturnPct
              ? state.milestone.achievedDayIndex
              : undefined,
          achievedDate:
            action.targetReturnPct === state.milestone.targetReturnPct
              ? state.milestone.achievedDate
              : undefined,
        },
        updatedAt: new Date().toISOString(),
      };

    case 'ADD_CUSTOM_STOCK': {
      const now = action.now ?? Date.now();
      return {
        ...state,
        stocks: [...state.stocks, action.stock],
        barsByStockId: {
          ...state.barsByStockId,
          [action.stock.id]: action.bars,
        },
        selectedStockId: action.stock.id,
        lastNotice: {
          kind: 'success',
          message: action.stock.isSimulatedTheme
            ? `已添加模拟题材「${action.stock.name}」：价格和事件均为虚构，不代表真实行情。`
            : `已创建虚构模拟股票「${action.stock.name}」。`,
          timestamp: now,
        },
        updatedAt: new Date().toISOString(),
      };
    }

    case 'PLACE_ORDER': {
      const now = action.now ?? Date.now();
      const currentPrice = getCurrentPriceAt(state.barsByStockId, action.stockId, state.revealedIndex);
      const stock = state.stocks.find((s) => s.id === action.stockId);
      const bar = getBarAtIndex(state.barsByStockId, action.stockId, state.revealedIndex);
      if (!stock || !bar) return state;

      const isLimit = action.orderType === 'limit';
      const limitPrice = isLimit ? round2(action.limitPrice ?? currentPrice) : currentPrice;
      const shouldFillImmediately =
        !isLimit ||
        (action.side === 'buy' && limitPrice >= currentPrice) ||
        (action.side === 'sell' && limitPrice <= currentPrice);

      if (action.side === 'buy') {
        if (shouldFillImmediately) {
          const val = validateBuyOrder(state, stock.id, action.shares);
          if (!val.valid || !val.shares || !val.price || !val.amount) {
            return {
              ...state,
              lastNotice: { kind: 'error', message: val.error || '买入失败。', timestamp: now },
            };
          }
          const fee = val.fee ?? 0;
          const totalCost = val.totalCost ?? round2(val.amount + fee);
          const trade: TradeRecord = {
            id: `tr-${state.trades.length + 1}-${now}`,
            dayIndex: state.revealedIndex,
            date: bar.date,
            stockId: stock.id,
            stockCode: stock.code,
            stockName: stock.name,
            side: 'buy',
            orderType: action.orderType,
            shares: val.shares,
            price: val.price,
            amount: val.amount,
            fee,
          };
          const next: SessionState = {
            ...state,
            cash: round2(state.cash - totalCost),
            positions: applyBuyFill(state.positions, stock.id, val.shares, val.amount, fee),
            trades: [trade, ...state.trades],
            lastNotice: {
              kind: 'success',
              message: `买入成交：${stock.name} ${val.shares} 股 @ ${val.price.toFixed(2)}（游戏规则手续费 ${fee.toFixed(2)}）。`,
              timestamp: now,
            },
            updatedAt: new Date().toISOString(),
          };
          return checkMilestoneUpdate({ ...next, equityCurve: upsertEquityCurve(next) });
        }

        // 挂出限价买单并预留现金
        const val = validateBuyOrder(state, stock.id, action.shares, limitPrice);
        if (!val.valid || !val.shares || !val.amount) {
          return {
            ...state,
            lastNotice: { kind: 'error', message: val.error || '限价买单校验失败。', timestamp: now },
          };
        }
        const fee = val.fee ?? 0;
        const reservedCash = val.totalCost ?? round2(val.amount + fee);
        const ord: PendingOrder = {
          id: `ord-${state.pendingOrders.length + 1}-${now}`,
          createdDayIndex: state.revealedIndex,
          createdDate: bar.date,
          stockId: stock.id,
          stockCode: stock.code,
          stockName: stock.name,
          side: 'buy',
          shares: val.shares,
          limitPrice,
          estimatedAmount: val.amount,
          estimatedFee: fee,
          reservedCash,
        };
        const next: SessionState = {
          ...state,
          cash: round2(state.cash - reservedCash),
          pendingOrders: [ord, ...state.pendingOrders],
          lastNotice: {
            kind: 'info',
            message: `已挂限价买单：${stock.name} ${val.shares} 股 @ ${limitPrice.toFixed(2)}（预留现金 ${reservedCash.toFixed(2)}）。`,
            timestamp: now,
          },
          updatedAt: new Date().toISOString(),
        };
        return { ...next, equityCurve: upsertEquityCurve(next) };
      }

      // 卖出逻辑
      if (shouldFillImmediately) {
        const val = validateSellOrder(state, stock.id, action.shares);
        if (!val.valid || !val.shares || !val.price || !val.amount) {
          return {
            ...state,
            lastNotice: { kind: 'error', message: val.error || '卖出失败。', timestamp: now },
          };
        }
        const fee = val.fee ?? 0;
        const net = val.netProceeds ?? Math.max(0, round2(val.amount - fee));
        const res = applySellFill(state.positions, stock.id, val.shares, val.amount, fee);
        const trade: TradeRecord = {
          id: `tr-${state.trades.length + 1}-${now}`,
          dayIndex: state.revealedIndex,
          date: bar.date,
          stockId: stock.id,
          stockCode: stock.code,
          stockName: stock.name,
          side: 'sell',
          orderType: action.orderType,
          shares: val.shares,
          price: val.price,
          amount: val.amount,
          fee,
          realizedPnl: res.realizedPnl,
        };
        const next: SessionState = {
          ...state,
          cash: round2(state.cash + net),
          positions: res.positions,
          trades: [trade, ...state.trades],
          lastNotice: {
            kind: 'success',
            message: `卖出成交：${stock.name} ${val.shares} 股 @ ${val.price.toFixed(2)}，已实现盈亏 ${res.realizedPnl >= 0 ? '+' : ''}${res.realizedPnl.toFixed(2)}。`,
            timestamp: now,
          },
          updatedAt: new Date().toISOString(),
        };
        return checkMilestoneUpdate({ ...next, equityCurve: upsertEquityCurve(next) });
      }

      // 挂出限价卖单并锁定股数
      const val = validateSellOrder(state, stock.id, action.shares, limitPrice);
      if (!val.valid || !val.shares || !val.amount) {
        return {
          ...state,
          lastNotice: { kind: 'error', message: val.error || '限价卖单校验失败。', timestamp: now },
        };
      }
      const fee = val.fee ?? 0;
      const ord: PendingOrder = {
        id: `ord-${state.pendingOrders.length + 1}-${now}`,
        createdDayIndex: state.revealedIndex,
        createdDate: bar.date,
        stockId: stock.id,
        stockCode: stock.code,
        stockName: stock.name,
        side: 'sell',
        shares: val.shares,
        limitPrice,
        estimatedAmount: val.amount,
        estimatedFee: fee,
        reservedCash: 0,
      };
      return {
        ...state,
        pendingOrders: [ord, ...state.pendingOrders],
        lastNotice: {
          kind: 'info',
          message: `已挂限价卖单：${stock.name} ${val.shares} 股 @ ${limitPrice.toFixed(2)}（已锁定股数）。`,
          timestamp: now,
        },
        updatedAt: new Date().toISOString(),
      };
    }

    case 'CANCEL_ORDER': {
      const now = action.now ?? Date.now();
      const target = state.pendingOrders.find((o) => o.id === action.orderId);
      if (!target) return state;
      const refund = target.side === 'buy' ? target.reservedCash : 0;
      const next: SessionState = {
        ...state,
        cash: round2(state.cash + refund),
        pendingOrders: state.pendingOrders.filter((o) => o.id !== action.orderId),
        lastNotice: {
          kind: 'info',
          message:
            target.side === 'buy'
              ? `已取消 ${target.stockName} 限价买单，退回预留现金 ${refund.toFixed(2)}。`
              : `已取消 ${target.stockName} 限价卖单，已释放 ${target.shares} 股。`,
          timestamp: now,
        },
        updatedAt: new Date().toISOString(),
      };
      return { ...next, equityCurve: upsertEquityCurve(next) };
    }

    case 'STEP_NEXT': {
      if (state.status !== 'active') return state;
      const now = action.now ?? Date.now();
      const beforeSnap = computeAccountSnapshot(state);

      // 玩法 A：历史走势回放（绝对不生成虚构新闻）
      if (state.mode === 'historical') {
        const activeBars = state.barsByStockId[state.selectedStockId] ?? [];
        const maxIdx = Math.max(0, activeBars.length - 1);
        if (state.revealedIndex >= maxIdx) {
          const refunded = getReservedCash(state.pendingOrders);
          return {
            ...state,
            status: 'finished',
            cash: round2(state.cash + refunded),
            pendingOrders: [],
            lastNotice: {
              kind: 'info',
              message: '已回放到真实历史数据末端，本局模拟交易已结算。',
              timestamp: now,
            },
            updatedAt: new Date().toISOString(),
          };
        }

        const nextIdx = state.revealedIndex + 1;
        const matched = matchPendingOrdersAtDay({
          pendingOrders: state.pendingOrders,
          positions: state.positions,
          cash: state.cash,
          trades: state.trades,
          barsByStockId: state.barsByStockId,
          dayIndex: nextIdx,
          now,
        });

        const isFinished = nextIdx >= maxIdx;
        const refundEnd = isFinished ? getReservedCash(matched.pendingOrders) : 0;
        const nextCash = round2(matched.cash + refundEnd);
        const nextPending = isFinished ? [] : matched.pendingOrders;

        const stockMoves: EventStockOutcome[] = state.stocks.map((s) => {
          const prev = getCurrentPriceAt(state.barsByStockId, s.id, state.revealedIndex);
          const cur = getCurrentPriceAt(state.barsByStockId, s.id, nextIdx);
          return {
            stockId: s.id,
            stockCode: s.code,
            stockName: s.name,
            prevClose: prev,
            newClose: cur,
            changePct: prev > 0 ? ((cur - prev) / prev) * 100 : 0,
          };
        });

        const nextDate = getBarAtIndex(state.barsByStockId, state.selectedStockId, nextIdx)?.date ?? '';
        let nextState: SessionState = {
          ...state,
          revealedIndex: nextIdx,
          viewIndex: nextIdx,
          cash: nextCash,
          positions: matched.positions,
          pendingOrders: nextPending,
          trades: matched.trades,
          status: isFinished ? 'finished' : 'active',
          updatedAt: new Date().toISOString(),
        };
        const afterSnap = computeAccountSnapshot(nextState);
        const feedback: RevealFeedback = {
          id: `fb-${nextIdx}-${now}`,
          dayIndex: nextIdx,
          date: nextDate,
          stockMoves,
          filledLimitOrdersCount: matched.filledCount,
          positionChanges: matched.filledMessages,
          assetsBefore: beforeSnap.totalAssets,
          assetsAfter: afterSnap.totalAssets,
          assetsDelta: round2(afterSnap.totalAssets - beforeSnap.totalAssets),
          progressNote: isFinished
            ? '已到达真实历史数据末端，本局自动结算。'
            : `已揭晓第 ${nextIdx + 1} / ${maxIdx + 1} 个真实交易日。`,
        };
        nextState = {
          ...nextState,
          equityCurve: upsertEquityCurve(nextState),
          lastFeedback: feedback,
          lastNotice: {
            kind: isFinished ? 'info' : matched.filledCount > 0 ? 'success' : 'info',
            message: isFinished
              ? '已到达真实历史数据末端，本局结算完成。'
              : `已推进至 ${nextDate}${matched.filledCount > 0 ? `（限价成交 ${matched.filledCount} 笔）` : ''}。`,
            timestamp: now,
          },
        };
        return nextState;
      }

      // 玩法 B：无限模拟（无固定天数上限，按需逐日生成）
      const rng = createStatefulRng(state.rngState);
      const pendingEvent = state.events.find((e) => e.phase === 'pending_reveal');
      const nextIdx = state.revealedIndex + 1;
      const firstBars = state.barsByStockId[state.stocks[0].id] ?? [];
      const lastDate = firstBars[firstBars.length - 1]?.date ?? '2026-09-01';
      const nextDate = nextTradingDate(lastDate);

      // 若当前没有待揭晓事件，先按概率触发一条事件（不推进价格，等待玩家决策并自动暂停）
      if (!pendingEvent) {
        const triggered = maybeGeneratePendingEvent({
          rng,
          stocks: state.stocks,
          nextDayIndex: nextIdx,
          nextDate,
          eventCounter: state.events.length,
          lastEventDayIndex: state.events[0]?.dayIndex,
        });
        if (triggered) {
          return {
            ...state,
            rngState: rng.getState(),
            events: [triggered, ...state.events],
            activeEventToastId: triggered.id,
            lastNotice: {
              kind: 'event',
              message: `模拟事件出现：${triggered.headline}（价格尚未揭晓，请先决策）。`,
              timestamp: now,
            },
            updatedAt: new Date().toISOString(),
          };
        }
      }

      // 揭晓新的一天（若存在 pendingEvent，则把其底层冲击应用到这一天的 OHLC K 线）
      const nextBarsByStockId: Record<string, DailyBar[]> = { ...state.barsByStockId };
      const stockMoves: EventStockOutcome[] = [];

      for (const stock of state.stocks) {
        const arr = nextBarsByStockId[stock.id] ?? [];
        const prevBar = arr[arr.length - 1];
        const driftDelta = pendingEvent?.impactSpec.stockDrifts[stock.id] ?? 0;
        const volMultiplier =
          pendingEvent && stock.id in pendingEvent.impactSpec.stockDrifts
            ? pendingEvent.impactSpec.volMultiplier
            : 1;
        const volumeMultiplier =
          pendingEvent && stock.id in pendingEvent.impactSpec.stockDrifts
            ? pendingEvent.impactSpec.volumeMultiplier
            : 1;
        const newBar = generateNextDailyBar({
          rng,
          prevBar,
          nextDate,
          baseDailyVol: stock.baseDailyVol ?? 0.016,
          baseVolume: stock.baseVolume ?? 150000,
          driftDelta,
          volMultiplier,
          volumeMultiplier,
          precision: stock.precision,
        });
        nextBarsByStockId[stock.id] = [...arr, newBar];
        stockMoves.push({
          stockId: stock.id,
          stockCode: stock.code,
          stockName: stock.name,
          prevClose: prevBar.close,
          newClose: newBar.close,
          changePct: prevBar.close > 0 ? ((newBar.close - prevBar.close) / prevBar.close) * 100 : 0,
        });
      }

      const matched = matchPendingOrdersAtDay({
        pendingOrders: state.pendingOrders,
        positions: state.positions,
        cash: state.cash,
        trades: state.trades,
        barsByStockId: nextBarsByStockId,
        dayIndex: nextIdx,
        now,
      });

      let revealedEvent: InfiniteSimEvent | undefined;
      const nextEvents = state.events.map((evt) => {
        if (pendingEvent && evt.id === pendingEvent.id) {
          const outcomes = stockMoves.filter((m) => evt.affectedStockIds.includes(m.stockId));
          const avg =
            outcomes.length > 0
              ? outcomes.reduce((s, o) => s + o.changePct, 0) / outcomes.length
              : 0;
          const summary =
            avg >= 0.8
              ? `事件揭晓：受影响模拟标的当日平均变动 +${avg.toFixed(2)}%。`
              : avg <= -0.8
                ? `事件揭晓：受影响模拟标的当日平均变动 ${avg.toFixed(2)}%。`
                : `事件揭晓：受影响模拟标的整体小幅震荡（平均 ${avg >= 0 ? '+' : ''}${avg.toFixed(2)}%）。`;
          revealedEvent = {
            ...evt,
            phase: 'revealed',
            actualOutcomes: outcomes,
            outcomeSummary: summary,
          };
          return revealedEvent;
        }
        return evt;
      });

      const nextStocks = state.stocks.map((s) => ({
        ...s,
        availableEndDate: nextDate,
        totalTradingDays: (nextBarsByStockId[s.id]?.length ?? 0),
      }));

      let nextState: SessionState = {
        ...state,
        rngState: rng.getState(),
        revealedIndex: nextIdx,
        viewIndex: nextIdx,
        stocks: nextStocks,
        barsByStockId: nextBarsByStockId,
        cash: matched.cash,
        positions: matched.positions,
        pendingOrders: matched.pendingOrders,
        trades: matched.trades,
        events: nextEvents,
        activeEventToastId: revealedEvent ? revealedEvent.id : state.activeEventToastId,
        updatedAt: new Date().toISOString(),
      };

      const afterSnap = computeAccountSnapshot(nextState);
      const feedback: RevealFeedback = {
        id: `fb-${nextIdx}-${now}`,
        dayIndex: nextIdx,
        date: nextDate,
        event: revealedEvent,
        stockMoves,
        filledLimitOrdersCount: matched.filledCount,
        positionChanges: matched.filledMessages,
        assetsBefore: beforeSnap.totalAssets,
        assetsAfter: afterSnap.totalAssets,
        assetsDelta: round2(afterSnap.totalAssets - beforeSnap.totalAssets),
        progressNote: revealedEvent
          ? `已揭晓模拟事件影响并推进至模拟第 ${nextIdx + 1} 日（${nextDate}）。`
          : `已推进至模拟第 ${nextIdx + 1} 日（${nextDate}）。`,
      };

      nextState = checkMilestoneUpdate({
        ...nextState,
        equityCurve: upsertEquityCurve(nextState),
        lastFeedback: feedback,
        lastNotice: {
          kind: revealedEvent ? 'event' : matched.filledCount > 0 ? 'success' : 'info',
          message: revealedEvent
            ? `已揭晓「${revealedEvent.headline}」的实际模拟价格影响。`
            : `已生成模拟第 ${nextIdx + 1} 日行情（${nextDate}）${matched.filledCount > 0 ? `，限价成交 ${matched.filledCount} 笔` : ''}。`,
          timestamp: now,
        },
      });
      return nextState;
    }

    case 'FINISH_SESSION': {
      const now = action.now ?? Date.now();
      const refunded = getReservedCash(state.pendingOrders);
      const next: SessionState = {
        ...state,
        status: 'finished',
        cash: round2(state.cash + refunded),
        pendingOrders: [],
        lastNotice: {
          kind: 'info',
          message: '本局已手动结束，可查看完整回顾并随时开启新局。',
          timestamp: now,
        },
        updatedAt: new Date().toISOString(),
      };
      return { ...next, equityCurve: upsertEquityCurve(next) };
    }

    default:
      return state;
  }
}
