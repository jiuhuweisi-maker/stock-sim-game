import type { DailyBar, HistoricalStockSeries, SessionState } from './types';

const DB_NAME = 'jiuhuweisi_stock_sim_v2';
const DB_VERSION = 1;
const STORE_SESSIONS = 'sessions';
const STORE_CHUNKS = 'bar_chunks';
const STORE_IMPORTS = 'imported_stocks';
export const BAR_CHUNK_SIZE = 100;

export type PersistResult = { ok: true } | { ok: false; errorMessage: string };

interface StoredSessionMeta {
  sessionId: string;
  meta: Omit<SessionState, 'barsByStockId' | 'storageError'>;
  barLengths: Record<string, number>;
  updatedAt: string;
}

interface StoredBarChunk {
  key: string; // `${sessionId}::${stockId}::${chunkIdx}`
  sessionId: string;
  stockId: string;
  chunkIdx: number;
  bars: DailyBar[];
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持 IndexedDB 本地存储。'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
        db.createObjectStore(STORE_SESSIONS, { keyPath: 'sessionId' });
      }
      if (!db.objectStoreNames.contains(STORE_CHUNKS)) {
        const chunkStore = db.createObjectStore(STORE_CHUNKS, { keyPath: 'key' });
        chunkStore.createIndex('by_session', 'sessionId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_IMPORTS)) {
        db.createObjectStore(STORE_IMPORTS, { keyPath: 'stock.id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('打开本地数据库失败。'));
  });
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('数据库读写操作失败。'));
  });
}

function txComplete(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('本地事务提交失败。'));
    tx.onabort = () => reject(tx.error ?? new Error('本地事务被中止。'));
  });
}

/**
 * 分段增量保存会话与全部历史日 K（每 100 根一段，绝不静默裁掉旧数据）。
 * 当存储不可用或配额不足时，返回明确的中文错误提示。
 */
export async function saveSessionIncremental(state: SessionState): Promise<PersistResult> {
  try {
    const db = await openDatabase();
    const { barsByStockId, storageError: _ignored, ...restMeta } = state;
    void _ignored;

    const barLengths: Record<string, number> = {};
    for (const [stockId, bars] of Object.entries(barsByStockId)) {
      barLengths[stockId] = bars.length;
    }

    const tx = db.transaction([STORE_SESSIONS, STORE_CHUNKS], 'readwrite');
    const sessionsStore = tx.objectStore(STORE_SESSIONS);
    const chunkStore = tx.objectStore(STORE_CHUNKS);

    const metaRecord: StoredSessionMeta = {
      sessionId: state.sessionId,
      meta: restMeta,
      barLengths,
      updatedAt: new Date().toISOString(),
    };
    sessionsStore.put(metaRecord);

    // 写入所有分段（长会话仍以小块存储，确保不丢失任何早期历史）
    for (const [stockId, bars] of Object.entries(barsByStockId)) {
      const totalChunks = Math.ceil(bars.length / BAR_CHUNK_SIZE);
      for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx += 1) {
        const start = chunkIdx * BAR_CHUNK_SIZE;
        const slice = bars.slice(start, start + BAR_CHUNK_SIZE);
        const chunk: StoredBarChunk = {
          key: `${state.sessionId}::${stockId}::${chunkIdx}`,
          sessionId: state.sessionId,
          stockId,
          chunkIdx,
          bars: slice,
        };
        chunkStore.put(chunk);
      }
    }

    await txComplete(tx);
    db.close();
    return { ok: true };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : '未知存储错误';
    return {
      ok: false,
      errorMessage: `本地持久化保存失败（进度暂存当前内存，关闭页面可能丢失）：${rawMsg}`,
    };
  }
}

export async function loadSessionById(sessionId: string): Promise<SessionState | null> {
  try {
    const db = await openDatabase();
    const tx = db.transaction([STORE_SESSIONS, STORE_CHUNKS], 'readonly');
    const sessionsStore = tx.objectStore(STORE_SESSIONS);
    const chunkStore = tx.objectStore(STORE_CHUNKS);

    const metaRecord = (await reqToPromise(sessionsStore.get(sessionId))) as
      | StoredSessionMeta
      | undefined;
    if (!metaRecord) {
      db.close();
      return null;
    }

    const index = chunkStore.index('by_session');
    const chunks = (await reqToPromise(index.getAll(sessionId))) as StoredBarChunk[];
    db.close();

    const byStock = new Map<string, StoredBarChunk[]>();
    for (const ch of chunks) {
      const list = byStock.get(ch.stockId) ?? [];
      list.push(ch);
      byStock.set(ch.stockId, list);
    }

    const barsByStockId: Record<string, DailyBar[]> = {};
    for (const [stockId, list] of byStock.entries()) {
      list.sort((a, b) => a.chunkIdx - b.chunkIdx);
      barsByStockId[stockId] = list.flatMap((c) => c.bars);
    }

    return {
      ...metaRecord.meta,
      barsByStockId,
      storageError: null,
    };
  } catch {
    return null;
  }
}

export async function listSavedSessions(): Promise<Array<Pick<SessionState, 'sessionId' | 'title' | 'mode' | 'currency' | 'revealedIndex' | 'updatedAt' | 'status'>>> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE_SESSIONS, 'readonly');
    const all = (await reqToPromise(tx.objectStore(STORE_SESSIONS).getAll())) as StoredSessionMeta[];
    db.close();
    return all
      .map((item) => ({
        sessionId: item.sessionId,
        title: item.meta.title,
        mode: item.meta.mode,
        currency: item.meta.currency,
        revealedIndex: item.meta.revealedIndex,
        updatedAt: item.updatedAt,
        status: item.meta.status,
      }))
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  } catch {
    return [];
  }
}

export async function saveImportedStock(series: HistoricalStockSeries): Promise<PersistResult> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE_IMPORTS, 'readwrite');
    tx.objectStore(STORE_IMPORTS).put(series);
    await txComplete(tx);
    db.close();
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      errorMessage: `导入股票保存失败：${err instanceof Error ? err.message : '未知错误'}`,
    };
  }
}

export async function loadImportedStocks(): Promise<HistoricalStockSeries[]> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE_IMPORTS, 'readonly');
    const list = (await reqToPromise(tx.objectStore(STORE_IMPORTS).getAll())) as HistoricalStockSeries[];
    db.close();
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function deleteImportedStock(stockId: string): Promise<void> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE_IMPORTS, 'readwrite');
    tx.objectStore(STORE_IMPORTS).delete(stockId);
    await txComplete(tx);
    db.close();
  } catch {
    // ignore
  }
}
