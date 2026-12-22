export { StockSimGame, type StockSimGameProps } from './StockSimGame';
export {
  BRIDGE_NAMESPACE,
  createEmbedBridge,
  isAllowedOrigin,
  normalizeOrigin,
  parseInboundCommand,
  type InboundBridgeCommand,
  type OutboundBridgeEvent,
} from './bridge';
export type { StockDataProvider, StockSearchMatch, StockSearchResult } from '../data/provider';
export { CompatibleApiStockProvider } from '../data/compatibleApiProvider';
export { parseHistoricalCsv, CSV_FORMAT_SPEC } from '../data/csvImport';
export type {
  AccountSnapshot,
  DailyBar,
  GameMode,
  HistoricalStockSeries,
  HistoryRangePreset,
  InfiniteSimEvent,
  OrderType,
  PendingOrder,
  SessionState,
  SessionSummary,
  StockIdentity,
  Timeframe,
  TradeRecord,
} from '../engine/types';
