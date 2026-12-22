import type { CurrencyCode, DailyBar, HistoricalStockSeries } from '../engine/types';

export interface CsvImportMeta {
  name: string;
  code: string;
  exchange: string;
  currency: CurrencyCode;
  sector?: string;
  /** 仅当用户明确知道并填写，或 CSV 自身含「价格口径」列时显示 */
  adjustmentNote?: string;
}

export interface DetectedCsvMeta {
  detectedFormat: 'stock-price-reveal' | 'generic';
  code?: string;
  exchange?: string;
  currency?: CurrencyCode;
  adjustmentNote?: string;
}

export type CsvImportResult =
  | {
      ok: true;
      series: HistoricalStockSeries;
    }
  | {
      ok: false;
      errors: string[];
    };

export const CSV_FORMAT_SPEC = `日期,开盘价(CNY),收盘价(CNY),最高价,最低价,成交量,价格口径
2025-01-02,100.00,102.40,103.50,99.20,1520000,前复权
2025-01-03,102.40,101.80,104.10,101.00,1280000,前复权`;

const DATE_RE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/;
const HEADER_CURRENCY_RE = /[(（]([A-Z]{3})[)）]/i;
const FILENAME_CODE_RE = /^([A-Za-z0-9.]+)-\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.csv$/i;

function normalizeDate(raw: string): string | null {
  const m = raw.trim().match(DATE_RE);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function detectDelimiter(headerLine: string): string {
  const commas = (headerLine.match(/,/g) ?? []).length;
  const semis = (headerLine.match(/;/g) ?? []).length;
  const tabs = (headerLine.match(/\t/g) ?? []).length;
  if (semis > commas && semis >= tabs) return ';';
  if (tabs > commas && tabs > semis) return '\t';
  return ',';
}

/** 剥离中英文括号单位，例如 “开盘价(CNY)” -> “开盘价” */
function normalizeHeaderName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[(（][^()（）]*[)）]/g, '')
    .replace(/\s+/g, '');
}

function findColumnIndex(headers: string[], candidates: string[]): number {
  const normalized = headers.map(normalizeHeaderName);
  for (const cand of candidates) {
    const idx = normalized.indexOf(cand);
    if (idx !== -1) return idx;
  }
  return -1;
}

function inferExchangeFromCode(code: string): string | undefined {
  const upper = code.trim().toUpperCase();
  if (/^6\d{5}$/.test(upper)) return '沪市';
  if (/^(0|3)\d{5}$/.test(upper)) return '深市';
  if (/^(4|8|92)\d{4,5}$/.test(upper)) return '北交所';
  if (/^\d{5}$/.test(upper)) return '港股';
  if (/^[A-Z][A-Z0-9.-]{0,9}$/.test(upper)) return '纳斯达克 / 美股';
  return undefined;
}

/**
 * 从 CSV 表头、首行与文件名自动识别元数据。
 * 原生支持 Jiuhuweisi Lab 主站「股票走势揭晓工作台」导出的格式：
 * `日期,开盘价(CNY),收盘价(CNY),最高价,最低价,成交量,价格口径`
 */
export function inspectCsvMetadata(rawText: string, filename?: string): DetectedCsvMeta {
  const result: DetectedCsvMeta = { detectedFormat: 'generic' };

  if (filename) {
    const baseName = filename.trim().split(/[\\/]/).pop() ?? '';
    const match = baseName.match(FILENAME_CODE_RE);
    if (match) {
      const code = match[1].toUpperCase();
      result.code = code;
      result.exchange = inferExchangeFromCode(code);
    }
  }

  const text = rawText.replace(/^\uFEFF/, '').trim();
  if (!text) return result;
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return result;

  const delimiter = detectDelimiter(lines[0]);
  const headers = splitCsvLine(lines[0], delimiter);

  const basisIdx = findColumnIndex(headers, ['价格口径', 'price_basis', '复权', '复权状态']);
  const openIdx = findColumnIndex(headers, ['open', '开盘', '开盘价']);
  const closeIdx = findColumnIndex(headers, ['close', '收盘', '收盘价']);

  for (const h of headers) {
    const curMatch = h.match(HEADER_CURRENCY_RE);
    if (curMatch) {
      const code = curMatch[1].toUpperCase();
      if (code === 'CNY' || code === 'USD' || code === 'HKD') {
        result.currency = code;
        break;
      }
    }
  }

  if (basisIdx !== -1 && lines.length >= 2) {
    const sampleRow = splitCsvLine(lines[1], delimiter);
    const basis = sampleRow[basisIdx]?.trim();
    if (basis) result.adjustmentNote = basis;
  }

  if (basisIdx !== -1 && openIdx === 1 && closeIdx === 2) {
    result.detectedFormat = 'stock-price-reveal';
  }

  if (!result.exchange && result.currency === 'USD') {
    result.exchange = '纳斯达克 / 美股';
  } else if (!result.exchange && result.currency === 'HKD') {
    result.exchange = '港股';
  }

  return result;
}

function detectPrecision(bars: DailyBar[]): number {
  let maxDecimals = 2;
  for (const b of bars.slice(0, 60)) {
    for (const v of [b.open, b.high, b.low, b.close]) {
      const s = String(v);
      const dot = s.indexOf('.');
      if (dot !== -1) {
        maxDecimals = Math.max(maxDecimals, Math.min(4, s.length - dot - 1));
      }
    }
  }
  return maxDecimals;
}

/**
 * 校验并解析用户导入的 CSV 历史股票日线：
 * - 兼容常规 OHLC 与主站「股票走势揭晓工作台」导出的 OC-HL 格式（自动识别列序与括号币种）
 * - 必需字段：date(日期), open(开盘/开盘价), high(最高/最高价), low(最低/最低价), close(收盘/收盘价)
 * - 可选字段：volume(成交量)、价格口径
 * - 检查格式、乱序自动排序、重复日期拒绝、缺失交易日大间隔提示、OHLC 合法性与正数值
 */
export function parseHistoricalCsv(rawText: string, meta: CsvImportMeta): CsvImportResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const cleanName = meta.name.trim();
  const cleanCode = meta.code.trim().toUpperCase();
  if (!cleanName) errors.push('请填写股票名称。');
  if (!cleanCode) errors.push('请填写股票代码。');

  const text = rawText.replace(/^\uFEFF/, '').trim();
  if (!text) {
    errors.push('CSV 内容为空，请粘贴或上传包含表头和日线数据的 CSV 文件。');
    return { ok: false, errors };
  }

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 3) {
    errors.push('CSV 至少需要 1 行表头和 2 个有效交易日记录。');
    return { ok: false, errors };
  }

  const delimiter = detectDelimiter(lines[0]);
  const headers = splitCsvLine(lines[0], delimiter);

  const dateIdx = findColumnIndex(headers, ['date', '日期', 'time', '交易日期', 'day']);
  const openIdx = findColumnIndex(headers, ['open', '开盘', '开盘价']);
  const highIdx = findColumnIndex(headers, ['high', '最高', '最高价']);
  const lowIdx = findColumnIndex(headers, ['low', '最低', '最低价']);
  const closeIdx = findColumnIndex(headers, ['close', '收盘', '收盘价']);
  const volIdx = findColumnIndex(headers, ['volume', 'vol', '成交量']);
  const basisIdx = findColumnIndex(headers, ['价格口径', 'price_basis', '复权', '复权状态']);

  const missing: string[] = [];
  if (dateIdx === -1) missing.push('date/日期');
  if (openIdx === -1) missing.push('open/开盘价');
  if (highIdx === -1) missing.push('high/最高价');
  if (lowIdx === -1) missing.push('low/最低价');
  if (closeIdx === -1) missing.push('close/收盘价');
  if (missing.length > 0) {
    errors.push(`CSV 缺少必需列：${missing.join('、')}。`);
    return { ok: false, errors };
  }

  const parsedBars: DailyBar[] = [];
  const seenDates = new Set<string>();
  const duplicateDates: string[] = [];
  let nonPositiveCount = 0;
  let detectedBasis = '';

  for (let i = 1; i < lines.length; i += 1) {
    const row = splitCsvLine(lines[i], delimiter);
    const lineNo = i + 1;
    const rawDate = row[dateIdx] ?? '';
    const date = normalizeDate(rawDate);
    if (!date) {
      errors.push(`第 ${lineNo} 行日期格式无效："${rawDate}"（请使用 YYYY-MM-DD）。`);
      if (errors.length >= 8) break;
      continue;
    }

    if (seenDates.has(date)) {
      duplicateDates.push(date);
      continue;
    }

    if (!detectedBasis && basisIdx !== -1) {
      const b = row[basisIdx]?.trim();
      if (b) detectedBasis = b;
    }

    const open = Number((row[openIdx] ?? '').replace(/,/g, ''));
    const high = Number((row[highIdx] ?? '').replace(/,/g, ''));
    const low = Number((row[lowIdx] ?? '').replace(/,/g, ''));
    const close = Number((row[closeIdx] ?? '').replace(/,/g, ''));
    if ([open, high, low, close].some((v) => !Number.isFinite(v))) {
      errors.push(`第 ${lineNo} 行（${date}）开高低收存在非数值或缺失字段。`);
      if (errors.length >= 8) break;
      continue;
    }
    if (open <= 0 || high <= 0 || low <= 0 || close <= 0) {
      nonPositiveCount += 1;
      continue;
    }
    const minBody = Math.min(open, close);
    const maxBody = Math.max(open, close);
    if (low > minBody + 1e-6 || high < maxBody - 1e-6 || low > high + 1e-6) {
      errors.push(`第 ${lineNo} 行（${date}）OHLC 关系非法：需满足 low ≤ min(open,close) ≤ max(open,close) ≤ high。`);
      if (errors.length >= 8) break;
      continue;
    }

    let volume: number | null = null;
    if (volIdx !== -1 && row[volIdx] !== undefined && row[volIdx] !== '') {
      const v = Number(row[volIdx].replace(/,/g, ''));
      if (!Number.isFinite(v) || v < 0) {
        warnings.push(`第 ${lineNo} 行（${date}）成交量无效，已按缺失处理。`);
      } else {
        volume = v;
      }
    }

    seenDates.add(date);
    parsedBars.push({ date, open, high, low, close, volume });
  }

  if (duplicateDates.length > 0) {
    errors.push(
      `检测到重复日期（共 ${duplicateDates.length} 条，如 ${duplicateDates.slice(0, 3).join('、')}），请去重后重新导入。`
    );
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }

  if (nonPositiveCount > 0) {
    warnings.push(`已跳过 ${nonPositiveCount} 条价格 ≤ 0 的记录（例如前复权早期负价区间），不参与交易模拟。`);
  }

  if (parsedBars.length < 2) {
    return { ok: false, errors: ['校验通过的正价格交易日不足 2 天，无法开展回放。'] };
  }

  let wasUnsorted = false;
  for (let i = 1; i < parsedBars.length; i += 1) {
    if (parsedBars[i].date < parsedBars[i - 1].date) {
      wasUnsorted = true;
      break;
    }
  }
  if (wasUnsorted) {
    parsedBars.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    warnings.push('原文件日期未按升序排列，已自动按交易日期升序整理。');
  }

  let bigGapCount = 0;
  for (let i = 1; i < parsedBars.length; i += 1) {
    const prevT = Date.parse(`${parsedBars[i - 1].date}T00:00:00Z`);
    const curT = Date.parse(`${parsedBars[i].date}T00:00:00Z`);
    const diffDays = (curT - prevT) / (1000 * 60 * 60 * 24);
    if (diffDays > 10) bigGapCount += 1;
  }
  if (bigGapCount > 0) {
    warnings.push(`检测到 ${bigGapCount} 处超过 10 个自然日的间隔（可能为长假或停牌/数据缺失，未补造任何行情）。`);
  }

  const hasVolume = parsedBars.some((b) => typeof b.volume === 'number' && Number.isFinite(b.volume));
  if (!hasVolume) {
    warnings.push('未提供成交量字段，图表将隐藏成交量副图。');
  }

  const startDate = parsedBars[0].date;
  const endDate = parsedBars[parsedBars.length - 1].date;
  const id = `csv-${meta.exchange.trim() || 'USER'}.${cleanCode}-${startDate}`;
  const finalAdjustmentNote = meta.adjustmentNote?.trim() || detectedBasis || undefined;

  return {
    ok: true,
    series: {
      stock: {
        id,
        code: cleanCode,
        name: cleanName,
        exchange: meta.exchange.trim() || '用户导入市场',
        sector: meta.sector?.trim() || '导入标的',
        currency: meta.currency,
        precision: detectPrecision(parsedBars),
        sourceLabel: '用户导入数据',
        sourceKind: 'user-csv',
        adjustmentNote: finalAdjustmentNote,
        availableStartDate: startDate,
        availableEndDate: endDate,
        totalTradingDays: parsedBars.length,
        hasVolume,
        description: `用户本地 CSV 导入（${startDate} 至 ${endDate}，共 ${parsedBars.length} 个交易日）。`,
      },
      bars: parsedBars,
      coverageNote: `数据来自用户本地 CSV，共 ${parsedBars.length} 个交易日；未补造任何缺失日期。`,
      warnings,
      fetchedAt: new Date().toISOString(),
    },
  };
}
