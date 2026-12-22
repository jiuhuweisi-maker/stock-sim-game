import type { CurrencyCode, HistoricalStockSeries } from '../engine/types';

export interface StockSearchMatch {
  id: string;
  code: string;
  name: string;
  exchange: string;
  currency: CurrencyCode;
  sourceLabel: string;
  adjustmentAvailable?: boolean;
}

export interface StockSearchResult {
  matches: StockSearchMatch[];
  /** 重名或跨市场多条匹配时为 true，需让玩家明确确认市场 */
  hasConflict: boolean;
  sourceLabel: string;
  error?: string;
}

/**
 * 独立于具体服务端的真实历史行情适配器契约。
 * 未连接已验证、获许可的数据源时，默认仅使用 CSV 导入后备，不伪造价格。
 */
export interface StockDataProvider {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  isConfigured(): boolean;
  search(query: string, signal?: AbortSignal): Promise<StockSearchResult>;
  loadHistory(
    stockId: string,
    options?: { adjusted?: boolean; signal?: AbortSignal }
  ): Promise<HistoricalStockSeries>;
}
