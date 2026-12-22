import { describe, expect, it } from 'vitest';
import { aggregateOhlc, computeTechnicalIndicators, filterBarsByRange } from '../src/engine/ohlc';
import type { DailyBar } from '../src/engine/types';

describe('日/周/月 OHLC 聚合与时间范围过滤', () => {
  const sampleDaily: DailyBar[] = [
    // 第 1 周
    { date: '2026-01-05', open: 100, high: 104, low: 99, close: 102, volume: 1000 },
    { date: '2026-01-06', open: 102, high: 108, low: 101, close: 107, volume: 1500 },
    { date: '2026-01-07', open: 107, high: 107.5, low: 98, close: 100, volume: 1200 },
    // 第 2 周
    { date: '2026-01-12', open: 101, high: 106, low: 100, close: 105, volume: 2000 },
    // 次月
    { date: '2026-02-02', open: 105, high: 112, low: 104, close: 110, volume: 1800 },
  ];

  it('周 K 正确聚合 open/high/low/close/volume', () => {
    const weekly = aggregateOhlc(sampleDaily, '1W');
    expect(weekly.length).toBe(3);
    expect(weekly[0]).toEqual({
      date: '2026-01-07',
      open: 100,
      high: 108,
      low: 98,
      close: 100,
      volume: 3700,
    });
    expect(weekly[1].open).toBe(101);
    expect(weekly[1].close).toBe(105);
  });

  it('月 K 正确聚合并支持渐进回放（不泄露未来价格）', () => {
    const partialDaily = sampleDaily.slice(0, 2); // 只揭晓到 1 月 6 日
    const partialMonthly = aggregateOhlc(partialDaily, '1M');
    expect(partialMonthly.length).toBe(1);
    expect(partialMonthly[0].high).toBe(108);
    expect(partialMonthly[0].low).toBe(99);
    expect(partialMonthly[0].close).toBe(107);

    const fullMonthly = aggregateOhlc(sampleDaily, '1M');
    expect(fullMonthly.length).toBe(2);
    expect(fullMonthly[0].low).toBe(98); // 完整月才看到 1 月 7 日低点
  });

  it('无成交量数据时绝不伪造 volume', () => {
    const noVol: DailyBar[] = [
      { date: '2026-01-05', open: 10, high: 11, low: 9.5, close: 10.5, volume: null },
      { date: '2026-01-06', open: 10.5, high: 12, low: 10, close: 11.5, volume: null },
    ];
    const weekly = aggregateOhlc(noVol, '1W');
    expect(weekly[0].volume).toBeNull();
  });

  it('快捷范围按交易日/自然年正确切片，技术指标不足时返回“数据不足”', () => {
    expect(filterBarsByRange(sampleDaily, 'ytd').length).toBe(5);
    expect(filterBarsByRange(sampleDaily, 'custom', '2026-01-06', '2026-01-12').length).toBe(3);

    const indShort = computeTechnicalIndicators(sampleDaily.slice(0, 3), 2);
    expect(indShort.every((item) => item.status === 'insufficient')).toBe(true);
    expect(indShort[0].status === 'insufficient' && indShort[0].reason).toContain('数据不足');
  });
});
