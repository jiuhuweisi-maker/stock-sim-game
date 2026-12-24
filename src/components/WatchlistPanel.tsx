import { useMemo, useState } from 'react';
import { Plus, Search, Upload, AlertTriangle } from 'lucide-react';
import { SimBeamField } from './ui/SimBeamField';
import { getCurrentPriceAt, getDayChangePctAt } from '../engine/account';
import {
  currencySymbol,
  formatPrice,
  type HistoricalStockSeries,
  type SessionState,
  type StockIdentity,
} from '../engine/types';
import type { StockSearchMatch, StockSearchResult } from '../data/provider';

interface WatchlistPanelProps {
  session: SessionState;
  importedSeries: HistoricalStockSeries[];
  apiConfigured: boolean;
  onSearchApi: (query: string) => Promise<StockSearchResult>;
  onSelectApiMatch: (match: StockSearchMatch) => void;
  onSelectSessionStock: (stockId: string) => void;
  onOpenCreateStock: (prefillName?: string) => void;
  onOpenDataModal: () => void;
  onLoadHistoricalSeries: (series: HistoricalStockSeries) => void;
}

export function WatchlistPanel({
  session,
  importedSeries,
  apiConfigured,
  onSearchApi,
  onSelectApiMatch,
  onSelectSessionStock,
  onOpenCreateStock,
  onOpenDataModal,
  onLoadHistoricalSeries,
}: WatchlistPanelProps) {
  const [query, setQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResult, setSearchResult] = useState<StockSearchResult | null>(null);

  const isInfinite = session.mode === 'infinite';

  const pendingEventStockIds = useMemo(() => {
    const ids = new Set<string>();
    for (const evt of session.events) {
      if (evt.phase === 'pending_reveal') {
        for (const id of evt.affectedStockIds) ids.add(id);
      }
    }
    return ids;
  }, [session.events]);

  const groupedInfiniteStocks = useMemo(() => {
    const map = new Map<string, StockIdentity[]>();
    const lower = query.trim().toLowerCase();
    for (const s of session.stocks) {
      if (
        lower &&
        !s.name.toLowerCase().includes(lower) &&
        !s.code.toLowerCase().includes(lower) &&
        !s.sector.toLowerCase().includes(lower)
      ) {
        continue;
      }
      const list = map.get(s.sector) ?? [];
      list.push(s);
      map.set(s.sector, list);
    }
    return Array.from(map.entries());
  }, [session.stocks, query]);

  const filteredImports = useMemo(() => {
    const lower = query.trim().toLowerCase();
    if (!lower) return importedSeries;
    return importedSeries.filter(
      (item) =>
        item.stock.name.toLowerCase().includes(lower) ||
        item.stock.code.toLowerCase().includes(lower) ||
        item.stock.exchange.toLowerCase().includes(lower)
    );
  }, [importedSeries, query]);

  const handleApiSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isInfinite || !query.trim()) return;
    setSearchLoading(true);
    try {
      const res = await onSearchApi(query.trim());
      setSearchResult(res);
    } finally {
      setSearchLoading(false);
    }
  };

  return (
    <aside className="ssg-card flex flex-col gap-3 p-3.5" aria-label="选股与自选股列表">
      <div className="flex items-center justify-between px-0.5">
        <div>
          <div className="text-[10px] font-medium tracking-wider text-[#7b8088] uppercase">
            WATCHLIST
          </div>
          <h2 className="text-[15.5px] font-semibold text-[#1d1d1f]">
            {isInfinite ? '模拟自选股' : '历史股票'}
          </h2>
        </div>
        {isInfinite ? (
          <button
            type="button"
            onClick={() => onOpenCreateStock(query.trim() || undefined)}
            className="ssg-btn inline-flex min-h-[30px] cursor-pointer items-center gap-1 rounded-full bg-[#0071e3] px-2.5 text-[11px] font-semibold text-white hover:bg-[#0077ed]"
          >
            <Plus className="h-3 w-3" />
            <span>新建</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenDataModal}
            className="ssg-btn inline-flex min-h-[30px] cursor-pointer items-center gap-1 rounded-full border border-black/[0.09] bg-white px-2.5 text-[11px] font-medium text-[#1d1d1f] hover:bg-[#f5f6fa]"
          >
            <Upload className="h-3 w-3" />
            <span>导入 CSV</span>
          </button>
        )}
      </div>

      {/* 名称 / 代码搜索框 */}
      <form onSubmit={handleApiSearch} className="relative flex items-center gap-1.5">
        <div className="relative flex-1">
          <SimBeamField radiusClass="rounded-xl">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 z-10 h-3.5 w-3.5 -translate-y-1/2 text-[#7b8088]" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (!e.target.value.trim()) setSearchResult(null);
              }}
              placeholder={isInfinite ? '筛选名称 / 代码 / 行业' : '搜索名称或代码'}
              aria-label="搜索股票名称或代码"
              className="min-h-[36px] w-full rounded-xl border border-black/[0.1] bg-[#f8f9fc] pr-2.5 pl-8 text-[12.5px] text-[#1d1d1f] focus:border-[#0071e3] focus:bg-white focus:outline-none"
            />
          </SimBeamField>
        </div>
        {!isInfinite && apiConfigured && (
          <button
            type="submit"
            disabled={searchLoading}
            className="ssg-btn min-h-[36px] shrink-0 cursor-pointer rounded-xl bg-[#1d1d1f] px-3 text-[12px] font-medium text-white hover:bg-black"
          >
            {searchLoading ? '…' : '查找'}
          </button>
        )}
      </form>

      {/* 历史模式搜索结果与市场冲突确认 */}
      {!isInfinite && searchResult && (
        <div className="space-y-1.5 rounded-xl border border-black/[0.08] bg-[#f8f9fc] p-2.5 text-[11.5px]">
          {searchResult.error ? (
            <p className="text-rose-700">{searchResult.error}</p>
          ) : searchResult.matches.length === 0 ? (
            <div className="space-y-1.5">
              <p className="text-[#5f6368]">
                未找到匹配的真实历史股票（不默认伪造为真实股票）。
              </p>
              <button
                type="button"
                onClick={() => onOpenCreateStock(query.trim())}
                className="ssg-btn w-full cursor-pointer rounded-lg bg-amber-100 px-2.5 py-1.5 text-left font-medium text-amber-900 hover:bg-amber-200/70"
              >
                前往无限模拟创建「{query.trim()}」模拟题材 →
              </button>
            </div>
          ) : (
            <>
              {searchResult.hasConflict && (
                <div className="flex items-start gap-1 rounded-lg bg-amber-50 p-1.5 text-amber-900">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>存在重名或跨市场匹配，请确认交易所与币种：</span>
                </div>
              )}
              {searchResult.matches.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectApiMatch(m)}
                  className="ssg-btn w-full cursor-pointer rounded-lg border border-black/[0.07] bg-white px-2.5 py-1.5 text-left hover:border-[#0071e3]/40"
                >
                  <div className="font-semibold text-[#1d1d1f]">{m.name}</div>
                  <div className="ssg-num text-[10.5px] text-[#5f6368]">
                    {m.code} · {m.exchange} · {m.currency} · {m.sourceLabel}
                  </div>
                </button>
              ))}
            </>
          )}
        </div>
      )}

      {/* 无限模拟按行业分组列表 */}
      {isInfinite ? (
        <div className="space-y-3">
          {groupedInfiniteStocks.length === 0 ? (
            <div className="space-y-2 rounded-xl bg-[#f8f9fc] p-3 text-center text-[12px] text-[#5f6368]">
              <p>未找到「{query}」对应的模拟标的。</p>
              <button
                type="button"
                onClick={() => onOpenCreateStock(query.trim())}
                className="ssg-btn cursor-pointer rounded-full bg-[#0071e3] px-3 py-1 text-[11.5px] font-medium text-white"
              >
                创建为虚构股 / 模拟题材
              </button>
            </div>
          ) : (
            groupedInfiniteStocks.map(([sector, items]) => (
              <div key={sector} className="space-y-1.5">
                <div className="px-1 text-[11px] font-medium text-[#7b8088]">{sector}</div>
                {items.map((stock) => {
                  const active = stock.id === session.selectedStockId;
                  const price = getCurrentPriceAt(
                    session.barsByStockId,
                    stock.id,
                    session.revealedIndex
                  );
                  const chg = getDayChangePctAt(
                    session.barsByStockId,
                    stock.id,
                    session.revealedIndex
                  );
                  const held = session.positions[stock.id]?.shares ?? 0;
                  const hasEvt = pendingEventStockIds.has(stock.id);
                  return (
                    <button
                      key={stock.id}
                      type="button"
                      onClick={() => onSelectSessionStock(stock.id)}
                      className={`ssg-btn w-full cursor-pointer rounded-2xl border px-3 py-2 text-left ${
                        active
                          ? 'border-[#0071e3]/40 bg-[#0071e3]/[0.06]'
                          : 'border-black/[0.06] bg-[#f8f9fc] hover:bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            <span className="truncate text-[13px] font-semibold text-[#1d1d1f]">
                              {stock.name}
                            </span>
                            {hasEvt && (
                              <span
                                className="h-2 w-2 shrink-0 rounded-full bg-amber-500"
                                title="存在待揭晓模拟事件"
                              />
                            )}
                          </div>
                          <div className="ssg-num text-[10.5px] text-[#7b8088]">
                            {stock.code}
                            {stock.isSimulatedTheme && (
                              <span className="ml-1 text-amber-800">· 模拟题材</span>
                            )}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="ssg-num text-[13px] font-semibold text-[#1d1d1f]">
                            {currencySymbol(stock.currency)}
                            {formatPrice(price, stock.precision)}
                          </div>
                          <div
                            className={`ssg-num text-[11px] font-semibold ${
                              chg >= 0 ? 'ssg-up-text' : 'ssg-down-text'
                            }`}
                          >
                            {chg >= 0 ? '+' : ''}
                            {chg.toFixed(2)}%
                          </div>
                        </div>
                      </div>
                      {held > 0 && (
                        <div className="ssg-num mt-1.5 flex items-center justify-between border-t border-black/[0.05] pt-1 text-[10.5px] text-[#0071e3]">
                          <span>已持有</span>
                          <span className="font-semibold">{held.toLocaleString('zh-CN')} 股</span>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      ) : (
        /* 历史模式：显示当前局标的 + 本地已导入 CSV 列表 */
        <div className="space-y-2">
          {filteredImports.length === 0 ? (
            <div className="space-y-2 rounded-2xl border border-dashed border-black/[0.12] bg-[#f8f9fc] p-3.5 text-center text-[12px] text-[#5f6368]">
              <p className="font-medium text-[#1d1d1f]">暂未导入真实历史 CSV</p>
              <p className="leading-snug text-[11px] text-[#7b8088]">
                独立应用默认不连接未获许可的第三方行情源。请导入本地 CSV 开展真实历史回放，或在“数据源 / CSV”中配置已授权兼容端点。
              </p>
              <button
                type="button"
                onClick={onOpenDataModal}
                className="ssg-btn cursor-pointer rounded-full bg-[#0071e3] px-3.5 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#0077ed]"
              >
                打开 CSV 导入
              </button>
            </div>
          ) : (
            filteredImports.map((series) => {
              const s = series.stock;
              const active = session.selectedStockId === s.id && session.mode === 'historical';
              const isDifferentCurrency =
                session.mode === 'historical' && s.currency !== session.currency;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onLoadHistoricalSeries(series)}
                  className={`ssg-btn w-full cursor-pointer rounded-2xl border px-3 py-2.5 text-left ${
                    active
                      ? 'border-[#0071e3]/40 bg-[#0071e3]/[0.06]'
                      : 'border-black/[0.06] bg-[#f8f9fc] hover:bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-semibold text-[#1d1d1f]">
                        {s.name}
                      </div>
                      <div className="ssg-num text-[10.5px] text-[#5f6368]">
                        {s.code} · {s.exchange} · {s.currency}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-white px-1.5 py-0.5 text-[10px] text-[#5f6368]">
                      {s.sourceLabel}
                    </span>
                  </div>
                  <div className="ssg-num mt-1 text-[10.5px] text-[#7b8088]">
                    {s.availableStartDate} → {s.availableEndDate}（{series.bars.length} 日）
                    {isDifferentCurrency && (
                      <span className="ml-1 text-amber-800">· 切换将开新账户</span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      )}
    </aside>
  );
}
