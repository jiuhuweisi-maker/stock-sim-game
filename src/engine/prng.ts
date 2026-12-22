/**
 * 可持久化状态的确定性 PRNG（FNV-1a + Mulberry32）
 * 支持导出当前 uint32 state，保证无限模拟分段保存/刷新恢复后历史与后续完全可复现。
 */

export interface StatefulRng {
  next: () => number;
  int: (min: number, max: number) => number;
  range: (min: number, max: number) => number;
  normal: () => number;
  pick: <T>(items: readonly T[]) => T;
  getState: () => number;
}

export function hashSeedToUint32(seed: string): number {
  let h = 2166136261 >>> 0;
  const text = seed.trim() || 'jiuhuweisi-stock-sim';
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 0x9e3779b9;
}

export function createStatefulRng(initialState: number): StatefulRng {
  let state = (initialState >>> 0) || 0x9e3779b9;
  let spareNormal: number | null = null;

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const int = (min: number, max: number): number => {
    const lo = Math.ceil(min);
    const hi = Math.floor(max);
    return lo + Math.floor(next() * (hi - lo + 1));
  };

  const range = (min: number, max: number): number => min + next() * (max - min);

  const normal = (): number => {
    if (spareNormal !== null) {
      const cached = spareNormal;
      spareNormal = null;
      return cached;
    }
    let u = 0;
    let v = 0;
    while (u === 0) u = next();
    while (v === 0) v = next();
    const mag = Math.sqrt(-2.0 * Math.log(u));
    spareNormal = mag * Math.sin(2.0 * Math.PI * v);
    return mag * Math.cos(2.0 * Math.PI * v);
  };

  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) throw new Error('Cannot pick from empty array');
    return items[Math.floor(next() * items.length)];
  };

  return {
    next,
    int,
    range,
    normal,
    pick,
    getState: () => state >>> 0,
  };
}

export function generateRandomSeed(): string {
  const prefixes = ['SIM', 'LAB', 'MKT', 'INF'];
  const prefix = prefixes[Math.floor(Math.random() * prefixes.length)];
  const num = Math.floor(1000 + Math.random() * 9000);
  const tail = Math.random().toString(36).slice(2, 5).toUpperCase();
  return `${prefix}-${num}-${tail}`;
}
