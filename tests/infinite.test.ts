import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { createCustomInfiniteStock, MIN_EVENT_GAP_DAYS } from '../src/engine/infiniteEngine';
import { loadSessionById, saveSessionIncremental } from '../src/engine/indexedDbStore';
import { createInfiniteSession, sessionReducer } from '../src/engine/sessionReducer';

describe('无限模拟持续生成、事件暂停揭晓与 IndexedDB 分段保存', () => {
  it('可连续推进超过 150 个交易日无上限、价格始终为正且同种子复现', () => {
    let a = createInfiniteSession({ seed: 'INF-REPRO-1' });
    let b = createInfiniteSession({ seed: 'INF-REPRO-1' });

    for (let i = 0; i < 160; i += 1) {
      a = sessionReducer(a, { type: 'STEP_NEXT', now: 1000 + i });
      b = sessionReducer(b, { type: 'STEP_NEXT', now: 1000 + i });
    }

    expect(a.revealedIndex).toBeGreaterThan(100);
    expect(a.totalAvailableDays).toBeNull();
    expect(a.barsByStockId[a.selectedStockId]).toEqual(b.barsByStockId[b.selectedStockId]);

    for (const stock of a.stocks) {
      const bars = a.barsByStockId[stock.id];
      for (const bar of bars) {
        expect(Number.isFinite(bar.close)).toBe(true);
        expect(bar.close).toBeGreaterThan(0);
        expect(bar.high).toBeGreaterThanOrEqual(Math.max(bar.open, bar.close));
        expect(bar.low).toBeLessThanOrEqual(Math.min(bar.open, bar.close));
      }
    }
  });

  it('事件触发时先进入 pending_reveal 不推进价格，再次推进后揭晓结果并输出客观反馈', () => {
    let state = createInfiniteSession({ seed: 'INF-EVT-PAUSE' });
    let sawPending = false;

    for (let i = 0; i < 90; i += 1) {
      const prevIdx = state.revealedIndex;
      const next = sessionReducer(state, { type: 'STEP_NEXT', now: 2000 + i });
      const pending = next.events.find((e) => e.phase === 'pending_reveal');
      if (pending) {
        sawPending = true;
        // 触发事件本步不推进价格，等待玩家决策
        expect(next.revealedIndex).toBe(prevIdx);
        expect(pending.actualOutcomes).toBeUndefined();

        // 玩家决策后再推进 -> 揭晓实际结果
        const revealedState = sessionReducer(next, { type: 'STEP_NEXT', now: 3000 + i });
        expect(revealedState.revealedIndex).toBe(prevIdx + 1);
        const doneEvt = revealedState.events.find((e) => e.id === pending.id);
        expect(doneEvt?.phase).toBe('revealed');
        expect(doneEvt?.actualOutcomes?.length).toBeGreaterThan(0);
        expect(revealedState.lastFeedback?.event?.id).toBe(pending.id);
        break;
      }
      state = next;
    }

    expect(sawPending).toBe(true);
  });

  it('两次模拟事件之间至少间隔 MIN_EVENT_GAP_DAYS 个交易日，避免频繁打断节奏', () => {
    let state = createInfiniteSession({ seed: 'INF-GAP-CHECK' });
    for (let i = 0; i < 160; i += 1) {
      state = sessionReducer(state, { type: 'STEP_NEXT', now: 5000 + i });
    }
    const ordered = [...state.events].sort((a, b) => a.dayIndex - b.dayIndex);
    for (let i = 1; i < ordered.length; i += 1) {
      expect(ordered[i].dayIndex - ordered[i - 1].dayIndex).toBeGreaterThanOrEqual(
        MIN_EVENT_GAP_DAYS
      );
    }
  });

  it('支持创建任意虚构股票与“模拟题材”并强制保留标注', () => {
    const state = createInfiniteSession({ seed: 'INF-THEME' });
    const dates = state.barsByStockId[state.stocks[0].id].map((b) => b.date);
    const created = createCustomInfiniteStock({
      name: '示例题材股',
      code: 'THEME01',
      sector: '科技成长',
      currency: 'CNY',
      initialPrice: 88,
      volatilityLevel: 'high',
      isSimulatedTheme: true,
      existingDates: dates,
      seed: state.seed,
    });
    expect(created.stock.isSimulatedTheme).toBe(true);
    expect(created.bars.length).toBe(dates.length);
  });

  it('IndexedDB 分段保存长会话完整历史，写入失败时返回明确错误提示', async () => {
    let state = createInfiniteSession({ seed: 'INF-IDB-1' });
    for (let i = 0; i < 120; i += 1) {
      state = sessionReducer(state, { type: 'STEP_NEXT', now: 4000 + i });
    }
    const totalBars = state.barsByStockId[state.selectedStockId].length;
    expect(totalBars).toBeGreaterThan(100);

    const saved = await saveSessionIncremental(state);
    expect(saved.ok).toBe(true);

    const loaded = await loadSessionById(state.sessionId);
    expect(loaded).not.toBeNull();
    expect(loaded?.barsByStockId[state.selectedStockId].length).toBe(totalBars);

    // 模拟 IndexedDB 不可用 -> 必须返回明确错误消息，不得静默吞错
    const origIdb = globalThis.indexedDB;
    vi.stubGlobal('indexedDB', undefined);
    try {
      const failRes = await saveSessionIncremental(state);
      expect(failRes.ok).toBe(false);
      if (!failRes.ok) {
        expect(failRes.errorMessage).toContain('保存失败');
      }
    } finally {
      vi.stubGlobal('indexedDB', origIdb);
    }
  });
});
