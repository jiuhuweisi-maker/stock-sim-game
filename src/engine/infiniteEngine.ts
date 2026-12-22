import { createStatefulRng, hashSeedToUint32, type StatefulRng } from './prng';
import { round2 } from './account';
import {
  SIM_EVENT_CATEGORY_LABELS,
  SIM_EVENT_INTENSITY_LABELS,
  type CurrencyCode,
  type DailyBar,
  type InfiniteSimEvent,
  type SimEventCategory,
  type SimEventIntensity,
  type StockIdentity,
  type StockStyle,
} from './types';

export interface InfiniteStockBlueprint {
  code: string;
  name: string;
  sector: string;
  style: StockStyle;
  basePrice: number;
  baseDailyVol: number;
  baseVolume: number;
  description: string;
}

/** 按行业分组的 5 只无限模拟开局虚构样例股 */
export const DEFAULT_INFINITE_BLUEPRINTS: InfiniteStockBlueprint[] = [
  {
    code: 'SIM68801',
    name: '星澜智算',
    sector: '科技成长',
    style: 'growth',
    basePrice: 68.5,
    baseDailyVol: 0.021,
    baseVolume: 190000,
    description: '虚构模拟标的：算力与企业软件服务，弹性较大。',
  },
  {
    code: 'SIM60108',
    name: '青禾食品',
    sector: '日常消费',
    style: 'consumer',
    basePrice: 42.8,
    baseDailyVol: 0.014,
    baseVolume: 145000,
    description: '虚构模拟标的：乳饮与零售品牌，波动相对温和。',
  },
  {
    code: 'SIM30019',
    name: '远航储能',
    sector: '新能源',
    style: 'cyclical',
    basePrice: 31.6,
    baseDailyVol: 0.019,
    baseVolume: 210000,
    description: '虚构模拟标的：储能系统与电池组件，周期起伏明显。',
  },
  {
    code: 'SIM60066',
    name: '稳泰水电',
    sector: '公用事业',
    style: 'defensive',
    basePrice: 18.4,
    baseDailyVol: 0.01,
    baseVolume: 120000,
    description: '虚构模拟标的：区域发电与水务运营，整体较平稳。',
  },
  {
    code: 'SIM68822',
    name: '康宁医药',
    sector: '医疗健康',
    style: 'healthcare',
    basePrice: 54.2,
    baseDailyVol: 0.017,
    baseVolume: 155000,
    description: '虚构模拟标的：医疗器械与专科药研发，受产品与政策影响。',
  },
];

export const INFINITE_SECTORS = [
  '科技成长',
  '日常消费',
  '新能源',
  '公用事业',
  '医疗健康',
  '高端制造',
  '传媒内容',
  '综合行业',
] as const;

export function nextTradingDate(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '2026-01-02';
  do {
    d.setUTCDate(d.getUTCDate() + 1);
  } while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}

/** 稳定正价格单日 K 线生成器（无固定价格天花板，防 NaN/负价） */
export function generateNextDailyBar(params: {
  rng: StatefulRng;
  prevBar: DailyBar;
  nextDate: string;
  baseDailyVol: number;
  baseVolume: number;
  driftDelta?: number;
  volMultiplier?: number;
  volumeMultiplier?: number;
  precision?: number;
}): DailyBar {
  const {
    rng,
    prevBar,
    nextDate,
    baseDailyVol,
    baseVolume,
    driftDelta = 0,
    volMultiplier = 1,
    volumeMultiplier = 1,
    precision = 2,
  } = params;

  const scale = 10 ** precision;
  const r = (v: number) => Math.round(v * scale) / scale;

  const prevClose = Number.isFinite(prevBar.close) && prevBar.close > 0 ? prevBar.close : 10;
  const effVol = Math.max(0.004, Math.min(0.06, baseDailyVol * volMultiplier));
  const noise = rng.normal() * effVol;
  // 微小正漂移 + 当日随机波动 + 事件冲击（不设价格上限，只限单日极端幅值）
  const rawLogRet = 0.00025 + driftDelta + noise;
  const logRet = Math.max(-0.095, Math.min(0.095, rawLogRet));

  const gap = Math.max(-0.028, Math.min(0.028, rng.normal() * effVol * 0.3));
  const open = Math.max(0.5, r(prevClose * Math.exp(gap)));
  const close = Math.max(0.5, r(prevClose * Math.exp(logRet)));

  const bodyHigh = Math.max(open, close);
  const bodyLow = Math.min(open, close);
  const wickUp = Math.min(0.036, Math.abs(rng.normal()) * effVol * 0.55);
  const wickDown = Math.min(0.036, Math.abs(rng.normal()) * effVol * 0.55);
  const high = Math.max(bodyHigh, r(bodyHigh * (1 + wickUp)));
  const low = Math.max(0.5, Math.min(bodyLow, r(bodyLow * (1 - wickDown))));

  const activity = 1 + Math.min(1.2, Math.abs(logRet) * 14);
  const volume = Math.max(
    5000,
    Math.round(baseVolume * rng.range(0.75, 1.35) * activity * volumeMultiplier)
  );

  return { date: nextDate, open, high, low, close, volume };
}

export function createInitialInfiniteStocksAndBars(
  seed: string,
  currency: CurrencyCode = 'CNY',
  warmupDays = 18
): {
  stocks: StockIdentity[];
  barsByStockId: Record<string, DailyBar[]>;
  rngState: number;
} {
  const rng = createStatefulRng(hashSeedToUint32(`${seed}::infinite`));
  const startDates: string[] = ['2026-09-01'];
  for (let i = 1; i <= warmupDays; i += 1) {
    startDates.push(nextTradingDate(startDates[i - 1]));
  }

  const stocks: StockIdentity[] = [];
  const barsByStockId: Record<string, DailyBar[]> = {};

  DEFAULT_INFINITE_BLUEPRINTS.forEach((bp, idx) => {
    const id = `sim-${bp.code.toLowerCase()}`;
    const initClose = round2(bp.basePrice * rng.range(0.94, 1.06));
    const bars: DailyBar[] = [
      {
        date: startDates[0],
        open: initClose,
        high: round2(initClose * 1.012),
        low: round2(Math.max(0.5, initClose * 0.988)),
        close: initClose,
        volume: bp.baseVolume,
      },
    ];
    for (let i = 1; i < startDates.length; i += 1) {
      bars.push(
        generateNextDailyBar({
          rng,
          prevBar: bars[i - 1],
          nextDate: startDates[i],
          baseDailyVol: bp.baseDailyVol,
          baseVolume: bp.baseVolume,
          precision: 2,
        })
      );
    }

    stocks.push({
      id,
      code: bp.code,
      name: bp.name,
      exchange: '模拟市场',
      sector: bp.sector,
      currency,
      precision: 2,
      sourceLabel: '本地模拟引擎',
      sourceKind: 'simulated',
      hasVolume: true,
      isSimulatedTheme: false,
      description: bp.description,
      style: bp.style,
      baseDailyVol: bp.baseDailyVol,
      baseVolume: bp.baseVolume,
      availableStartDate: bars[0].date,
      availableEndDate: bars[bars.length - 1].date,
      totalTradingDays: bars.length,
    });
    barsByStockId[id] = bars;
    void idx;
  });

  return { stocks, barsByStockId, rngState: rng.getState() };
}

export function createCustomInfiniteStock(params: {
  name: string;
  code: string;
  sector: string;
  currency: CurrencyCode;
  initialPrice: number;
  volatilityLevel: 'low' | 'medium' | 'high';
  isSimulatedTheme: boolean;
  existingDates: string[];
  seed: string;
}): { stock: StockIdentity; bars: DailyBar[] } {
  const cleanName = params.name.trim();
  const cleanCode = params.code.trim().toUpperCase();
  const id = `sim-custom-${cleanCode.replace(/[^A-Z0-9_-]/g, '')}-${Date.now().toString(36)}`;
  const baseVol =
    params.volatilityLevel === 'high' ? 0.024 : params.volatilityLevel === 'low' ? 0.011 : 0.017;
  const baseVolume = 150000;
  const rng = createStatefulRng(hashSeedToUint32(`${params.seed}::${id}`));

  const dates = params.existingDates.length > 0 ? params.existingDates : ['2026-09-01'];
  const startPrice = Math.max(0.5, round2(params.initialPrice));
  // 反向生成与已有交易日完全对齐的历史模拟 K 线（不改变其他股票）
  const bars: DailyBar[] = [];
  let cursorClose = startPrice;
  for (let i = 0; i < dates.length; i += 1) {
    const prev: DailyBar = {
      date: dates[i],
      open: cursorClose,
      high: cursorClose,
      low: cursorClose,
      close: cursorClose,
      volume: baseVolume,
    };
    const bar = generateNextDailyBar({
      rng,
      prevBar: prev,
      nextDate: dates[i],
      baseDailyVol: baseVol,
      baseVolume,
      precision: 2,
    });
    bars.push(bar);
    cursorClose = bar.close;
  }

  // 使最后一个（当前交易日）收盘价贴近玩家设定的初始价格
  const lastClose = bars[bars.length - 1].close;
  const scaleFactor = lastClose > 0 ? startPrice / lastClose : 1;
  const normalizedBars = bars.map((b) => {
    const open = Math.max(0.5, round2(b.open * scaleFactor));
    const close = Math.max(0.5, round2(b.close * scaleFactor));
    const high = Math.max(open, close, round2(b.high * scaleFactor));
    const low = Math.max(0.5, Math.min(open, close, round2(b.low * scaleFactor)));
    return { ...b, open, high, low, close };
  });

  const stock: StockIdentity = {
    id,
    code: cleanCode,
    name: cleanName,
    exchange: '模拟市场',
    sector: params.sector || '综合行业',
    currency: params.currency,
    precision: 2,
    sourceLabel: '本地模拟引擎',
    sourceKind: 'simulated',
    hasVolume: true,
    isSimulatedTheme: params.isSimulatedTheme,
    description: params.isSimulatedTheme
      ? '玩家创建的模拟题材，价格和事件均为虚构，不代表真实行情。'
      : '玩家创建的虚构模拟股票。',
    style:
      params.volatilityLevel === 'high'
        ? 'growth'
        : params.volatilityLevel === 'low'
          ? 'defensive'
          : 'consumer',
    baseDailyVol: baseVol,
    baseVolume,
    availableStartDate: normalizedBars[0].date,
    availableEndDate: normalizedBars[normalizedBars.length - 1].date,
    totalTradingDays: normalizedBars.length,
  };

  return { stock, bars: normalizedBars };
}

interface EventTemplate {
  category: SimEventCategory;
  intensity: SimEventIntensity;
  scope: 'single' | 'sector' | 'market';
  headline: (target: string) => string;
  background: (target: string) => string;
  clue: string;
  uncertaintyNote: string;
  /** 底层方向概率倾向（绝不保证单一方向必涨必跌） */
  upBiasProb: number;
}

const EVENT_TEMPLATES: EventTemplate[] = [
  {
    category: 'earnings',
    intensity: 'high',
    scope: 'single',
    headline: (t) => `${t}模拟季度财报即将披露，市场关注毛利表现`,
    background: (t) => `（模拟事件）${t}即将发布最新模拟财务数据，上一期费用投入引发机构不同讨论。`,
    clue: '线索：营收增速预期平稳，但研发与渠道费用占比成为分歧焦点。',
    uncertaintyNote: '结果存在双向可能，预期已部分计入前期波动。',
    upBiasProb: 0.52,
  },
  {
    category: 'product',
    intensity: 'medium',
    scope: 'single',
    headline: (t) => `${t}召开模拟新品与交付进度沟通会`,
    background: (t) => `（模拟事件）${t}对外展示新一代业务线阶段性成果，并同步更新订单排期。`,
    clue: '线索：首批测试反馈分化，关键看量产良率与后续客户转化。',
    uncertaintyNote: '新品消息可能延续上涨，也可能出现预期兑现后的回吐。',
    upBiasProb: 0.55,
  },
  {
    category: 'supply_chain',
    intensity: 'medium',
    scope: 'sector',
    headline: (t) => `${t}行业模拟上游原料报价与库存周期变动`,
    background: (t) => `（模拟事件）渠道模拟调研显示${t}板块核心组件交付节奏与报价出现阶段性变化。`,
    clue: '线索：具备成本传导能力的公司与依赖现货采购的公司或呈分化。',
    uncertaintyNote: '短期影响幅度取决于市场对持续性的判断。',
    upBiasProb: 0.45,
  },
  {
    category: 'policy',
    intensity: 'high',
    scope: 'sector',
    headline: (t) => `${t}方向迎来模拟行业标准与政策意见征询`,
    background: () => `（模拟事件）相关模拟规划聚焦规范秩序与鼓励技术升级，细则尚待落地。`,
    clue: '线索：合规成本上升与长期格局优化同时被市场讨论。',
    uncertaintyNote: '政策类事件往往伴随着较大的日内振幅与方向分歧。',
    upBiasProb: 0.5,
  },
  {
    category: 'industry',
    intensity: 'low',
    scope: 'sector',
    headline: (t) => `${t}板块模拟终端景气度数据更新`,
    background: (t) => `（模拟事件）最新模拟追踪指标显示${t}终端活跃度与此前预期略有差异。`,
    clue: '线索：成交量能否放大将是验证情绪延续的重要参考。',
    uncertaintyNote: '轻微事件可能很快被日常随机波动消化。',
    upBiasProb: 0.5,
  },
  {
    category: 'macro',
    intensity: 'high',
    scope: 'market',
    headline: () => '模拟宏观环境与流动性预期出现新信号',
    background: () => '（模拟事件）多项模拟宏观读数密集发布窗口临近，资金在成长与防御板块间重新权衡。',
    clue: '线索：整体风险偏好波动可能同步波及多只模拟股票。',
    uncertaintyNote: '不同风格标的的反应强度与方向可能出现明显分化。',
    upBiasProb: 0.5,
  },
];

/** 两次模拟事件之间的最小冷却交易日数（避免频繁打断看盘节奏） */
export const MIN_EVENT_GAP_DAYS = 10;

export function maybeGeneratePendingEvent(params: {
  rng: StatefulRng;
  stocks: StockIdentity[];
  nextDayIndex: number;
  nextDate: string;
  eventCounter: number;
  lastEventDayIndex?: number;
}): InfiniteSimEvent | null {
  const { rng, stocks, nextDayIndex, nextDate, eventCounter, lastEventDayIndex } = params;
  if (stocks.length === 0) return null;

  if (
    lastEventDayIndex !== undefined &&
    nextDayIndex - lastEventDayIndex < MIN_EVENT_GAP_DAYS
  ) {
    return null;
  }

  // 冷却期结束后约 12% 概率触发模拟事件（综合平均约每 15~18 个交易日一次）
  if (rng.next() > 0.12) return null;

  const template = rng.pick(EVENT_TEMPLATES);
  let affected: StockIdentity[] = [];
  let targetLabel = '';

  if (template.scope === 'market') {
    affected = stocks;
    targetLabel = '全市场模拟标的';
  } else if (template.scope === 'sector') {
    const sectors = Array.from(new Set(stocks.map((s) => s.sector)));
    const pickedSector = rng.pick(sectors);
    affected = stocks.filter((s) => s.sector === pickedSector);
    targetLabel = pickedSector;
  } else {
    const picked = rng.pick(stocks);
    affected = [picked];
    targetLabel = picked.name;
  }

  const baseMag =
    template.intensity === 'high' ? 0.036 : template.intensity === 'medium' ? 0.024 : 0.014;
  const stockDrifts: Record<string, number> = {};
  for (const s of affected) {
    // 每只标的独立判定涨跌方向，避免板块/市场事件永远同涨同跌
    const dir = rng.next() < template.upBiasProb ? 1 : -1;
    const magnitude = baseMag * rng.range(0.55, 1.35);
    stockDrifts[s.id] = Number((dir * magnitude).toFixed(5));
  }

  return {
    id: `inf-evt-${eventCounter + 1}-d${nextDayIndex}`,
    dayIndex: nextDayIndex,
    date: nextDate,
    category: template.category,
    categoryLabel: SIM_EVENT_CATEGORY_LABELS[template.category],
    intensity: template.intensity,
    intensityLabel: SIM_EVENT_INTENSITY_LABELS[template.intensity],
    headline: template.headline(targetLabel),
    background: template.background(targetLabel),
    clue: template.clue,
    uncertaintyNote: template.uncertaintyNote,
    affectedStockIds: affected.map((s) => s.id),
    affectedSectors: Array.from(new Set(affected.map((s) => s.sector))),
    isMarketWide: template.scope === 'market',
    phase: 'pending_reveal',
    impactSpec: {
      stockDrifts,
      volMultiplier: template.intensity === 'high' ? 1.65 : template.intensity === 'medium' ? 1.4 : 1.2,
      volumeMultiplier: template.intensity === 'high' ? 1.9 : template.intensity === 'medium' ? 1.5 : 1.25,
    },
  };
}
