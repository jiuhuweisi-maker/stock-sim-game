import { useState } from 'react';
import { X, Upload, Globe, AlertCircle, CheckCircle2, Sparkles } from 'lucide-react';
import {
  CSV_FORMAT_SPEC,
  inspectCsvMetadata,
  parseHistoricalCsv,
} from '../data/csvImport';
import type { CurrencyCode, HistoricalStockSeries } from '../engine/types';

interface DataSourceModalProps {
  apiBaseUrl: string;
  onSaveApiBaseUrl: (url: string) => void;
  onImportCsvSeries: (series: HistoricalStockSeries) => void;
  onClose: () => void;
}

export function DataSourceModal({
  apiBaseUrl,
  onSaveApiBaseUrl,
  onImportCsvSeries,
  onClose,
}: DataSourceModalProps) {
  const [tab, setTab] = useState<'csv' | 'api'>('csv');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [exchange, setExchange] = useState('沪市');
  const [currency, setCurrency] = useState<CurrencyCode>('CNY');
  const [adjustmentNote, setAdjustmentNote] = useState('');
  const [csvText, setCsvText] = useState('');
  const [detectedBadge, setDetectedBadge] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [successMsg, setSuccessMsg] = useState('');
  const [urlInput, setUrlInput] = useState(apiBaseUrl);

  const applyDetectedMeta = (text: string, filename?: string) => {
    const detected = inspectCsvMetadata(text, filename);
    if (detected.code && !code.trim()) setCode(detected.code);
    if (detected.code && !name.trim()) setName(detected.code);
    else if (filename && !name.trim()) setName(filename.replace(/\.csv$/i, ''));
    if (detected.exchange) setExchange(detected.exchange);
    if (detected.currency) setCurrency(detected.currency);
    if (detected.adjustmentNote) setAdjustmentNote(detected.adjustmentNote);

    if (detected.detectedFormat === 'stock-price-reveal') {
      const parts = [
        '已自动识别「股票走势揭晓工作台」导出格式',
        detected.currency ? `币种 ${detected.currency}` : '',
        detected.adjustmentNote ? `口径 ${detected.adjustmentNote}` : '',
      ].filter(Boolean);
      setDetectedBadge(parts.join(' · '));
    } else {
      setDetectedBadge('');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrors([]);
    setWarnings([]);
    setSuccessMsg('');
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? '');
      setCsvText(content);
      applyDetectedMeta(content, file.name);
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleCsvTextChange = (nextText: string) => {
    setCsvText(nextText);
    if (nextText.includes('\n')) {
      applyDetectedMeta(nextText);
    } else {
      setDetectedBadge('');
    }
  };

  const handleParseAndImport = (e: React.FormEvent) => {
    e.preventDefault();
    setErrors([]);
    setWarnings([]);
    setSuccessMsg('');
    const result = parseHistoricalCsv(csvText, {
      name,
      code,
      exchange,
      currency,
      adjustmentNote: adjustmentNote.trim() || undefined,
    });
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setWarnings(result.series.warnings);
    setSuccessMsg(
      `校验通过：已导入 ${result.series.stock.name}（${result.series.bars.length} 个交易日，${result.series.stock.availableStartDate} 至 ${result.series.stock.availableEndDate}）。`
    );
    onImportCsvSeries(result.series);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#0d1520]/50 p-4 backdrop-blur-xs">
      <div className="my-auto w-full max-w-xl rounded-[26px] border border-black/[0.08] bg-white p-5 shadow-[0_24px_60px_rgba(15,23,42,0.24)] sm:p-6">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-[19px] font-semibold text-[#1d1d1f]">历史数据源与 CSV 导入</h2>
            <p className="mt-0.5 text-[12px] text-[#5f6368]">
              诚实声明：默认不连接未获许可的第三方行情接口，绝不用假数据冒充真实行情。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭数据源弹窗"
            className="ssg-btn inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[#7b8088] hover:bg-black/[0.06]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 inline-flex rounded-full bg-black/[0.06] p-1">
          <button
            type="button"
            onClick={() => setTab('csv')}
            className={`ssg-btn inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold ${
              tab === 'csv' ? 'bg-white text-[#1d1d1f] shadow-xs' : 'text-[#5f6368]'
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>CSV 导入（推荐）</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('api')}
            className={`ssg-btn inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold ${
              tab === 'api' ? 'bg-white text-[#1d1d1f] shadow-xs' : 'text-[#5f6368]'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            <span>兼容 API 配置</span>
          </button>
        </div>

        {tab === 'csv' ? (
          <form onSubmit={handleParseAndImport} className="mt-4 space-y-3 text-[12.5px]">
            {/* 主站股票走势台 CSV 导入引导 */}
            <div className="rounded-2xl border border-[#0071e3]/20 bg-[#0071e3]/[0.05] px-3.5 py-2.5 text-[12px] leading-relaxed text-[#1d1d1f]">
              <div className="flex items-center gap-1.5 font-semibold text-[#005bb5]">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>可直接从网站的「股票走势揭晓工作台」导入</span>
              </div>
              <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-[11.5px] text-[#334155]">
                <li>打开 Jiuhuweisi Lab 主站的「股票走势揭晓工作台」，搜索任意股票并选择区间；</li>
                <li>点击右侧栏的「<strong>下载 CSV</strong>」按钮保存到本地；</li>
                <li>回到这里点击下方「<strong>选择本地文件</strong>」，系统会自动识别代码、币种与价格口径。</li>
              </ol>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label htmlFor="csv-name" className="mb-1 block font-medium text-[#334155]">
                  股票名称 *
                </label>
                <input
                  id="csv-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如 贵州茅台（导入后可改中文名）"
                  className="min-h-[38px] w-full rounded-xl border border-black/[0.12] px-3"
                />
              </div>
              <div>
                <label htmlFor="csv-code" className="mb-1 block font-medium text-[#334155]">
                  股票代码 *
                </label>
                <input
                  id="csv-code"
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="例如 600519 / AAPL"
                  className="ssg-num min-h-[38px] w-full rounded-xl border border-black/[0.12] px-3"
                />
              </div>
              <div>
                <label htmlFor="csv-exchange" className="mb-1 block font-medium text-[#334155]">
                  市场 / 交易所
                </label>
                <input
                  id="csv-exchange"
                  type="text"
                  value={exchange}
                  onChange={(e) => setExchange(e.target.value)}
                  className="min-h-[38px] w-full rounded-xl border border-black/[0.12] px-3"
                />
              </div>
              <div>
                <label htmlFor="csv-currency" className="mb-1 block font-medium text-[#334155]">
                  报价币种
                </label>
                <select
                  id="csv-currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="min-h-[38px] w-full rounded-xl border border-black/[0.12] bg-white px-3"
                >
                  <option value="CNY">CNY（人民币）</option>
                  <option value="USD">USD（美元）</option>
                  <option value="HKD">HKD（港币）</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="csv-adj" className="mb-1 block font-medium text-[#334155]">
                复权状态（可选，导入主站 CSV 时自动识别）
              </label>
              <input
                id="csv-adj"
                type="text"
                value={adjustmentNote}
                onChange={(e) => setAdjustmentNote(e.target.value)}
                placeholder="例如：前复权 / 不复权 / 拆股调整"
                className="min-h-[36px] w-full rounded-xl border border-black/[0.12] px-3"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="csv-textarea" className="font-medium text-[#334155]">
                  选择 CSV 文件或直接粘贴内容
                </label>
                <label className="cursor-pointer rounded-full bg-[#f1f5f9] px-2.5 py-1 text-[11px] font-medium text-[#0071e3] hover:bg-[#e2e8f0]">
                  选择本地文件
                  <input type="file" accept=".csv,text/csv" onChange={handleFileChange} className="hidden" />
                </label>
              </div>
              <textarea
                id="csv-textarea"
                rows={5}
                value={csvText}
                onChange={(e) => handleCsvTextChange(e.target.value)}
                placeholder={CSV_FORMAT_SPEC}
                className="ssg-num w-full rounded-xl border border-black/[0.12] bg-[#f8f9fc] p-3 font-mono text-[11.5px]"
              />
              {detectedBadge && (
                <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>{detectedBadge}</span>
                </div>
              )}
              <p className="mt-1 text-[11px] text-[#7b8088]">
                原生兼容主站「日期,开盘价(CNY/USD/HKD),收盘价(...),最高价,最低价,成交量,价格口径」与标准 OHLC 表头；自动校验格式、排序、重复日期与缺失间隔。
              </p>
            </div>

            {errors.length > 0 && (
              <div className="space-y-1 rounded-xl bg-rose-50 p-3 text-[11.5px] text-rose-700">
                {errors.map((err) => (
                  <div key={err} className="flex items-start gap-1.5">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{err}</span>
                  </div>
                ))}
              </div>
            )}

            {warnings.length > 0 && (
              <div className="space-y-1 rounded-xl bg-amber-50 p-3 text-[11.5px] text-amber-900">
                {warnings.map((w) => (
                  <div key={w}>提示：{w}</div>
                ))}
              </div>
            )}

            {successMsg && (
              <div className="flex items-start gap-1.5 rounded-xl bg-emerald-50 p-3 text-[11.5px] text-emerald-800">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="ssg-btn min-h-[38px] cursor-pointer rounded-full border border-black/[0.1] bg-white px-4 text-[12.5px] font-medium text-[#5f6368]"
              >
                关闭
              </button>
              <button
                type="submit"
                className="ssg-btn min-h-[38px] cursor-pointer rounded-full bg-[#0071e3] px-5 text-[12.5px] font-semibold text-white hover:bg-[#0077ed]"
              >
                校验并导入
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-4 space-y-3 text-[12.5px]">
            <div className="rounded-xl border border-amber-500/25 bg-amber-50 p-3 text-[12px] leading-relaxed text-amber-900">
              <strong>当前阻塞点与许可说明：</strong>主站现有 <code>/api/stocks/*</code> 代理自东方财富、腾讯财经与 Yahoo Finance 非官方接口，无独立再分发许可且受 CORS 限制。因此本独立应用默认留空不连接，仅保留标准契约供您填写已授权的自建端点。
            </div>
            <div>
              <label htmlFor="api-base-url" className="mb-1 block font-medium text-[#334155]">
                已授权兼容 API 基础地址（留空则仅使用 CSV 导入）
              </label>
              <input
                id="api-base-url"
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://your-authorized-api.example"
                className="min-h-[38px] w-full rounded-xl border border-black/[0.12] px-3"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="ssg-btn min-h-[38px] cursor-pointer rounded-full border border-black/[0.1] bg-white px-4 font-medium text-[#5f6368]"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  onSaveApiBaseUrl(urlInput.trim());
                  onClose();
                }}
                className="ssg-btn min-h-[38px] cursor-pointer rounded-full bg-[#0071e3] px-5 font-semibold text-white"
              >
                保存配置
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
