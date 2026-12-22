/** 单日 OHLCV 行情（成交量可选，缺失时为 null/undefined，不伪造） */
export interface DailyBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number | null;
}

export type GameMode = 'historical' | 'infinite';

export type Timeframe = '1D' | '1W' | '1M';

export type HistoryRangePreset =
  | '30d'
  | '90d'
  | '180d'
  | '365d'
  | '600d'
  | 'ytd'
  | 'all'
  | 'custom';

export type CurrencyCode = 'CNY' | 'USD' | 'HKD' | string;

export type StockSourceKind = 'user-csv' | 'compatible-api' | 'simulated';

export type StockStyle = 'growth' | 'consumer' | 'cyclical' | 'defensive' | 'healthcare';

export interface StockIdentity {
  id: string;
  code: string;
  name: string;
  exchange: string;
  sector: string;
  currency: CurrencyCode;
  precision: number;
  sourceLabel: string;
  sourceKind: StockSourceKind;
  /** 仅当数据源明确提供复权信息时展示 */
  adjustmentNote?: string;
  availableStartDate?: string;
  availableEndDate?: string;
  totalTradingDays?: number;
  hasVolume: boolean;
  /** 无限模拟中，若玩家输入真实公司名/代码作为模拟题材，必须醒目标注 */
  isSimulatedTheme?: boolean;
  description?: string;
  style?: StockStyle;
  baseDailyVol?: number;
  baseVolume?: number;
}

export interface HistoricalStockSeries {
  stock: StockIdentity;
  bars: DailyBar[];
  coverageNote?: string;
  warnings: string[];
  fetchedAt?: string;
}

export type SimEventCategory =
  | 'earnings'
  | 'product'
  | 'supply_chain'
  | 'policy'
  | 'industry'
  | 'macro';

export const SIM_EVENT_CATEGORY_LABELS: Record<SimEventCategory, string> = {
  earnings: '公司财报',
  product: '新品动态',
  supply_chain: '供应链',
  policy: '政策动向',
  industry: '行业变化',
  macro: '宏观环境',
};

export type SimEventIntensity = 'low' | 'medium' | 'high';

export const SIM_EVENT_INTENSITY_LABELS: Record<SimEventIntensity, string> = {
  low: '轻微',
  medium: '中等',
  high: '显著',
};

export type SimEventPhase = 'pending_reveal' | 'revealed';

export interface EventImpactSpec {
  /** 揭晓当日每只受影响股票的定向冲击（对数收益） */
  stockDrifts: Record<string, number>;
  /** 揭晓当日波动率放大倍数 */
  volMultiplier: number;
  /** 成交量放大倍数 */
  volumeMultiplier: number;
}

export interface EventStockOutcome {
  stockId: string;
  stockCode: string;
  stockName: string;
  prevClose: number;
  newClose: number;
  changePct: number;
}

export interface InfiniteSimEvent {
  id: string;
  /** 触发于哪一个模拟交易日（等待揭晓的下一日索引） */
  dayIndex: number;
  date: string;
  category: SimEventCategory;
  categoryLabel: string;
  intensity: SimEventIntensity;
  intensityLabel: string;
  headline: string;
  background: string;
  clue: string;
  uncertaintyNote: string;
  affectedStockIds: string[];
  affectedSectors: string[];
  isMarketWide: boolean;
  phase: SimEventPhase;
  /** 底层模拟冲击参数：界面在 pending_reveal 阶段不得泄露方向 */
  impactSpec: EventImpactSpec;
  /** 仅在 phase === 'revealed' 时填充的实际发生结果 */
  actualOutcomes?: EventStockOutcome[];
  outcomeSummary?: string;
}

export type TradeSide = 'buy' | 'sell';

export type OrderType = 'market' | 'limit';

/** 固定游戏规则模拟手续费（不冒充任何交易所真实费率） */
export const GAME_RULE_FEE_RATE = 0.0005;
export const GAME_RULE_MIN_FEE = 1;
export const DEFAULT_INITIAL_CASH = 100000;

export interface PendingOrder {
  id: string;
  createdDayIndex: number;
  createdDate: string;
  stockId: string;
  stockCode: string;
  stockName: string;
  side: TradeSide;
  shares: number;
  limitPrice: number;
  estimatedAmount: number;
  estimatedFee: number;
  /** 限价买单预留现金（含预估手续费），卖单为 0 */
  reservedCash: number;
}

export interface TradeRecord {
  id: string;
  dayIndex: number;
  date: string;
  stockId: string;
  stockCode: string;
  stockName: string;
  side: TradeSide;
  orderType: OrderType;
  shares: number;
  price: number;
  amount: number;
  fee: number;
  realizedPnl?: number;
}

export interface Position {
  stockId: string;
  shares: number;
  avgCost: number;
  totalCost: number;
}

export interface PositionSummary {
  stockId: string;
  stockCode: string;
  stockName: string;
  sector: string;
  shares: number;
  availableShares: number;
  lockedShares: number;
  avgCost: number;
  currentPrice: number;
  marketValue: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
  weightPct: number;
}

export interface AccountSnapshot {
  currency: CurrencyCode;
  initialCash: number;
  cash: number;
  reservedCash: number;
  marketValue: number;
  totalAssets: number;
  totalPnl: number;
  totalReturnPct: number;
  realizedPnl: number;
  unrealizedPnl: number;
  totalFeesPaid: number;
  positions: PositionSummary[];
}

export interface EquitySnapshot {
  dayIndex: number;
  date: string;
  totalAssets: number;
  cash: number;
  reservedCash: number;
  marketValue: number;
  returnPct: number;
}

export interface RevealFeedback {
  id: string;
  dayIndex: number;
  date: string;
  event?: InfiniteSimEvent;
  stockMoves: EventStockOutcome[];
  filledLimitOrdersCount: number;
  positionChanges: string[];
  assetsBefore: number;
  assetsAfter: number;
  assetsDelta: number;
  progressNote: string;
}

export interface MilestoneConfig {
  enabled: boolean;
  targetReturnPct: number;
  achievedDayIndex?: number;
  achievedDate?: string;
}

export interface BranchMetadata {
  parentSessionId: string;
  branchDayIndex: number;
  branchDate: string;
}

export type SessionStatus = 'active' | 'finished';

export interface SessionState {
  sessionId: string;
  title: string;
  mode: GameMode;
  status: SessionStatus;
  currency: CurrencyCode;
  initialCash: number;
  seed: string;
  /** 无限模拟专用：可持久化 Mulberry32 状态，确保恢复后序列 100% 一致 */
  rngState: number;
  /** 当前已揭晓到的日线索引（0 .. maxIndex） */
  revealedIndex: number;
  /** 当前图表查看位置（0 .. revealedIndex），拖动滑杆只改 viewIndex */
  viewIndex: number;
  /** 历史模式：真实可用日线长度固定；无限模拟：null（无上限） */
  totalAvailableDays: number | null;
  selectedStockId: string;
  stocks: StockIdentity[];
  /** 已加载/已生成的日线字典（历史模式为真实完整序列，无限模式按需逐日追加） */
  barsByStockId: Record<string, DailyBar[]>;
  cash: number;
  positions: Record<string, Position>;
  pendingOrders: PendingOrder[];
  trades: TradeRecord[];
  equityCurve: EquitySnapshot[];
  /** 仅无限模拟模式使用；历史模式严格保持空数组 */
  events: InfiniteSimEvent[];
  activeEventToastId: string | null;
  lastFeedback: RevealFeedback | null;
  lastNotice: {
    kind: 'info' | 'success' | 'error' | 'event';
    message: string;
    timestamp: number;
  } | null;
  milestone: MilestoneConfig;
  branchFrom?: BranchMetadata;
  storageError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SessionSummary {
  sessionId: string;
  mode: GameMode;
  currency: CurrencyCode;
  durationDays: number;
  startDate: string;
  endDate: string;
  initialCash: number;
  finalAssets: number;
  totalPnl: number;
  totalReturnPct: number;
  realizedPnl: number;
  unrealizedPnl: number;
  totalFeesPaid: number;
  tradeCount: number;
  milestoneAchieved: boolean;
  equityCurve: EquitySnapshot[];
  majorEvents: InfiniteSimEvent[];
  trades: TradeRecord[];
}

export interface OrderValidationResult {
  valid: boolean;
  error?: string;
  shares?: number;
  price?: number;
  amount?: number;
  fee?: number;
  totalCost?: number;
  netProceeds?: number;
}

export type IndicatorResult =
  | {
      id: string;
      label: string;
      status: 'ready';
      value: string;
      note: string;
    }
  | {
      id: string;
      label: string;
      status: 'insufficient';
      reason: string;
    };

export const CURRENCY_SYMBOLS: Record<string, string> = {
  CNY: '¥',
  USD: '$',
  HKD: 'HK$',
};

export function currencySymbol(currency: CurrencyCode): string {
  return CURRENCY_SYMBOLS[currency] ?? `${currency} `;
}

export function formatMoney(value: number, currency: CurrencyCode, precision = 2): string {
  const sym = currencySymbol(currency);
  const abs = Math.abs(value).toLocaleString('zh-CN', {
    minimumFractionDigits: precision,
    maximumFractionDigits: precision,
  });
  return value < 0 ? `-${sym}${abs}` : `${sym}${abs}`;
}

export function formatPrice(value: number, precision = 2): string {
  return value.toLocaleString('zh-CN', {
    minimumFractionDigits: precision,
    maximumFractionDigits: precision,
  });
}

export const HISTORICAL_BADGE_TEXT = '历史行情真实 · 模拟交易 · 不构成投资建议';
export const INFINITE_BADGE_TEXT = '模拟行情与事件 · 均为虚构 · 不构成投资建议';
export const SIM_EVENT_BADGE_TEXT = '模拟事件 · 非真实公告 · 不构成投资建议';
export const SIM_THEME_WARNING_TEXT = '仅用作模拟题材，价格和事件均为虚构，不代表该股票真实行情';
export const GAME_RULE_FEE_LABEL = '游戏规则固定费率 0.05%，最低 1 单位，不代表交易所真实费率';
