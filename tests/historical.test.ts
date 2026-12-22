import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inspectCsvMetadata, parseHistoricalCsv } from '../src/data/csvImport';
import {
  createBranchFromView,
  createHistoricalSession,
  sessionReducer,
} from '../src/engine/sessionReducer';

describe('历史模式 CSV 导入校验、回放防泄露与分支隔离', () => {
  it('解析并自动排序乱序 CSV，提示缺失间隔，标记为用户导入数据', () => {
    const csv = `日期,开盘,最高,最低,收盘,成交量
2025-01-20,105,108,104,107,1500
2025-01-02,100,103,99,102,1000
2025-01-03,102,104,101,103,1200`;
    const res = parseHistoricalCsv(csv, {
      name: '示例测试股',
      code: 'TEST1',
      exchange: '沪市',
      currency: 'CNY',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.series.stock.sourceLabel).toBe('用户导入数据');
    expect(res.series.bars[0].date).toBe('2025-01-02');
    expect(res.series.bars[2].date).toBe('2025-01-20');
    expect(res.series.warnings.some((w) => w.includes('升序'))).toBe(true);
    expect(res.series.warnings.some((w) => w.includes('10 个自然日'))).toBe(true);
  });

  it('拒绝重复日期与非法 OHLC 关系', () => {
    const dupCsv = `date,open,high,low,close
2025-01-02,10,11,9,10.5
2025-01-02,10.5,12,10,11`;
    const dupRes = parseHistoricalCsv(dupCsv, {
      name: '重复测试',
      code: 'DUP',
      exchange: '沪市',
      currency: 'CNY',
    });
    expect(dupRes.ok).toBe(false);
    if (!dupRes.ok) expect(dupRes.errors.some((e) => e.includes('重复日期'))).toBe(true);

    const badOhlc = `date,open,high,low,close
2025-01-02,10,9,8,10.5
2025-01-03,10,12,9,11`;
    const badRes = parseHistoricalCsv(badOhlc, {
      name: '非法测试',
      code: 'BAD',
      exchange: '沪市',
      currency: 'CNY',
    });
    expect(badRes.ok).toBe(false);
  });

  it('历史模式不产生虚构新闻，拖动回放滑杆不改持仓且分支不覆盖原局', () => {
    const csv = `date,open,high,low,close
2025-01-02,10,11,9.5,10.5
2025-01-03,10.5,12,10,11.5
2025-01-06,11.5,13,11,12.5
2025-01-07,12.5,14,12,13.5`;
    const parsed = parseHistoricalCsv(csv, {
      name: '回放测试',
      code: 'RP01',
      exchange: '沪市',
      currency: 'CNY',
    });
    if (!parsed.ok) throw new Error('expected ok');

    let state = createHistoricalSession([parsed.series], parsed.series.stock.id, 100000, 1);
    expect(state.events.length).toBe(0);
    state = sessionReducer(state, { type: 'STEP_NEXT', now: 1 });
    state = sessionReducer(state, {
      type: 'PLACE_ORDER',
      stockId: parsed.series.stock.id,
      side: 'buy',
      orderType: 'market',
      shares: 100,
      now: 2,
    });
    const originalRevealed = state.revealedIndex;
    const originalShares = state.positions[parsed.series.stock.id].shares;

    // 拖动 viewIndex 到第 0 日：不改变持仓或 revealedIndex
    const viewingPast = sessionReducer(state, { type: 'SET_VIEW_INDEX', index: 0 });
    expect(viewingPast.viewIndex).toBe(0);
    expect(viewingPast.revealedIndex).toBe(originalRevealed);
    expect(viewingPast.positions[parsed.series.stock.id].shares).toBe(originalShares);

    // 尝试越界查看未来：必须被钳制在 revealedIndex
    const attemptFuture = sessionReducer(state, { type: 'SET_VIEW_INDEX', index: 99 });
    expect(attemptFuture.viewIndex).toBe(originalRevealed);

    // 从过去创建独立分支：不修改原局
    const branch = createBranchFromView(viewingPast);
    expect(branch.sessionId).not.toBe(state.sessionId);
    expect(branch.revealedIndex).toBe(0);
    expect(branch.branchFrom?.parentSessionId).toBe(state.sessionId);
    expect(state.positions[parsed.series.stock.id].shares).toBe(originalShares);
  });

  it('原生兼容主站「股票走势揭晓工作台」导出的 OC-HL CSV 格式并自动识别元数据', () => {
    // 模拟 StockPlayground.tsx handleExportCsv 输出：BOM + \r\n + 日期,开盘价(USD),收盘价(USD),最高价,最低价,成交量,价格口径
    const mainSiteUsdCsv = [
      '\ufeff日期,开盘价(USD),收盘价(USD),最高价,最低价,成交量,价格口径',
      '2025-01-02,150.00,152.50,154.00,149.20,1200000,拆股调整',
      '2025-01-03,152.50,151.00,153.20,150.10,980000,拆股调整',
    ].join('\r\n');

    const detected = inspectCsvMetadata(mainSiteUsdCsv, 'AAPL-2025-01-02_2025-01-03.csv');
    expect(detected.detectedFormat).toBe('stock-price-reveal');
    expect(detected.code).toBe('AAPL');
    expect(detected.currency).toBe('USD');
    expect(detected.adjustmentNote).toBe('拆股调整');

    const parsed = parseHistoricalCsv(mainSiteUsdCsv, {
      name: 'Apple',
      code: detected.code || 'AAPL',
      exchange: detected.exchange || '纳斯达克',
      currency: detected.currency || 'USD',
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    // 验证列序开/收/高/低未错位
    expect(parsed.series.bars[0]).toEqual({
      date: '2025-01-02',
      open: 150,
      close: 152.5,
      high: 154,
      low: 149.2,
      volume: 1200000,
    });
    expect(parsed.series.stock.adjustmentNote).toBe('拆股调整');
  });

  it('只读验证：按主站公式内存导出 1.600519.json 并完整跑通导入→回放→买入', () => {
    const samplePath = resolve(process.cwd(), '..', 'public', 'data', 'stocks', '1.600519.json');
    if (!existsSync(samplePath)) return;
    const raw = JSON.parse(readFileSync(samplePath, 'utf8')) as {
      code: string;
      name: string;
      currency: string;
      price_basis: string;
      rows: [string, number, number, number, number, number][];
    };
    const header = `日期,开盘价(${raw.currency}),收盘价(${raw.currency}),最高价,最低价,成交量,价格口径`;
    const body = raw.rows.map((r) => [...r, raw.price_basis].join(','));
    const csv = ['\ufeff' + header, ...body].join('\r\n');

    const meta = inspectCsvMetadata(csv, `${raw.code}-2011-03-01_2026-12-22.csv`);
    expect(meta.detectedFormat).toBe('stock-price-reveal');
    expect(meta.code).toBe('600519');
    expect(meta.exchange).toBe('沪市');
    expect(meta.currency).toBe('CNY');

    const parsed = parseHistoricalCsv(csv, {
      name: raw.name,
      code: meta.code!,
      exchange: meta.exchange!,
      currency: meta.currency!,
      adjustmentNote: meta.adjustmentNote,
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    // 早期前复权负价格行应被安全跳过并提示
    expect(parsed.series.warnings.some((w) => w.includes('价格 ≤ 0'))).toBe(true);
    expect(parsed.series.bars.length).toBeGreaterThan(1000);
    expect(parsed.series.bars.every((b) => b.close > 0)).toBe(true);

    let session = createHistoricalSession([parsed.series], parsed.series.stock.id, 100000, 100);
    session = sessionReducer(session, {
      type: 'PLACE_ORDER',
      stockId: parsed.series.stock.id,
      side: 'buy',
      orderType: 'market',
      shares: 100,
      now: 1,
    });
    expect(session.positions[parsed.series.stock.id]?.shares).toBe(100);
    const nextSession = sessionReducer(session, { type: 'STEP_NEXT', now: 2 });
    expect(nextSession.revealedIndex).toBe(101);
  });
});
