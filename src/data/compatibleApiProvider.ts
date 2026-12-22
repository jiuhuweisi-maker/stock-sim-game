import type { DailyBar, HistoricalStockSeries } from '../engine/types';
import type { StockDataProvider, StockSearchMatch, StockSearchResult } from './provider';

type RawStockRow = [string, number, number, number, number, number];

interface RawApiHistoryResponse {
  id: string;
  code: string;
  name: string;
  exchange: string;
  currency: string;
  precision?: number;
  adjusted?: boolean;
  price_basis?: string;
  source?: string;
  coverage_note?: string;
  rows?: RawStockRow[];
}

/**
 * 兼容 Jiuhuweisi Lab 主站 /api/stocks/* 接口契约的适配器。
 * 注意：默认未连接（baseUrl 为空），独立应用不会擅自硬编码第三方接口或绕过限制抓取。
 * 仅当用户手动填写已获授权且允许跨域访问（CORS）的服务地址时才会发起请求。
 */
export class CompatibleApiStockProvider implements StockDataProvider {
  readonly id = 'compatible-api';
  readonly label = '兼容历史行情 API（需自备授权端点）';
  readonly description =
    '对接 /api/stocks/search 与 /api/stocks/history/:id 契约；默认未连接，避免依赖未获许可的第三方非官方接口。';

  private baseUrl: string;

  constructor(baseUrl = '') {
    this.baseUrl = this.normalizeBaseUrl(baseUrl);
  }

  private normalizeBaseUrl(raw: string): string {
    return raw.trim().replace(/\/+$/, '');
  }

  setBaseUrl(raw: string): void {
    this.baseUrl = this.normalizeBaseUrl(raw);
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  isConfigured(): boolean {
    return /^https?:\/\//i.test(this.baseUrl);
  }

  async search(query: string, signal?: AbortSignal): Promise<StockSearchResult> {
    if (!this.isConfigured()) {
      return {
        matches: [],
        hasConflict: false,
        sourceLabel: this.label,
        error: '尚未配置已授权的历史行情 API 地址。请使用 CSV 导入，或先配置兼容端点。',
      };
    }
    const q = query.trim();
    if (!q) {
      return { matches: [], hasConflict: false, sourceLabel: this.label };
    }
    try {
      const res = await fetch(`${this.baseUrl}/api/stocks/search?q=${encodeURIComponent(q)}`, {
        signal,
      });
      if (!res.ok) {
        return {
          matches: [],
          hasConflict: false,
          sourceLabel: this.label,
          error: `行情搜索服务返回 HTTP ${res.status}，请检查端点状态或改用 CSV 导入。`,
        };
      }
      const json = (await res.json()) as { matches?: Array<Record<string, unknown>> };
      const matches: StockSearchMatch[] = (json.matches ?? []).map((item) => ({
        id: String(item.id ?? ''),
        code: String(item.code ?? ''),
        name: String(item.name ?? item.code ?? ''),
        exchange: String(item.exchange ?? '未知市场'),
        currency: String(item.currency ?? 'CNY'),
        sourceLabel: '兼容 API',
        adjustmentAvailable:
          String(item.id ?? '').startsWith('0.') ||
          String(item.id ?? '').startsWith('1.') ||
          String(item.id ?? '').startsWith('116.'),
      }));
      const uniqueCodes = new Set(matches.map((m) => m.code.toUpperCase()));
      const uniqueNames = new Set(matches.map((m) => m.name.toUpperCase()));
      const hasConflict =
        matches.length > 1 && (uniqueCodes.size < matches.length || uniqueNames.size < matches.length);
      return {
        matches,
        hasConflict,
        sourceLabel: '兼容 API',
      };
    } catch (err) {
      return {
        matches: [],
        hasConflict: false,
        sourceLabel: this.label,
        error: `无法访问行情搜索服务（可能为 CORS 或网络受阻）：${err instanceof Error ? err.message : '未知错误'}`,
      };
    }
  }

  async loadHistory(
    stockId: string,
    options?: { adjusted?: boolean; signal?: AbortSignal }
  ): Promise<HistoricalStockSeries> {
    if (!this.isConfigured()) {
      throw new Error('尚未配置已授权的历史行情 API 地址。');
    }
    const adjusted = Boolean(options?.adjusted);
    const res = await fetch(
      `${this.baseUrl}/api/stocks/history/${encodeURIComponent(stockId)}?adjusted=${adjusted}`,
      { signal: options?.signal }
    );
    if (!res.ok) {
      throw new Error(`历史行情接口返回 HTTP ${res.status}。`);
    }
    const payload = (await res.json()) as RawApiHistoryResponse;
    const rawRows = payload.rows ?? [];
    const warnings: string[] = [];
    const bars: DailyBar[] = [];
    let skippedNonPositive = 0;

    for (const row of rawRows) {
      if (!Array.isArray(row) || row.length < 5) continue;
      const [date, open, close, high, low, volume] = row;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      if (![open, close, high, low].every((v) => Number.isFinite(v))) continue;
      if (open <= 0 || close <= 0 || high <= 0 || low <= 0) {
        skippedNonPositive += 1;
        continue;
      }
      bars.push({
        date,
        open,
        high,
        low,
        close,
        volume: Number.isFinite(volume) && volume >= 0 ? volume : null,
      });
    }

    if (skippedNonPositive > 0) {
      warnings.push(
        `已自动剔除 ${skippedNonPositive} 条价格 ≤ 0 的早期前复权记录（避免负价格无法计算模拟仓位）。`
      );
    }

    if (bars.length < 2) {
      throw new Error('接口返回的有效正价格历史日线不足 2 天。');
    }

    bars.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const hasVolume = bars.some((b) => typeof b.volume === 'number' && Number.isFinite(b.volume));

    return {
      stock: {
        id: payload.id,
        code: payload.code,
        name: payload.name,
        exchange: payload.exchange,
        sector: '历史行情',
        currency: payload.currency,
        precision: payload.precision ?? (payload.exchange === '港股' ? 3 : 2),
        sourceLabel: payload.source ? `${payload.source}（兼容 API）` : '兼容 API',
        sourceKind: 'compatible-api',
        adjustmentNote: payload.price_basis || undefined,
        availableStartDate: bars[0].date,
        availableEndDate: bars[bars.length - 1].date,
        totalTradingDays: bars.length,
        hasVolume,
      },
      bars,
      coverageNote: payload.coverage_note,
      warnings,
      fetchedAt: new Date().toISOString(),
    };
  }
}
