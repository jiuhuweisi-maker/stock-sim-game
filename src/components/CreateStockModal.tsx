import { useState } from 'react';
import { X, AlertTriangle } from 'lucide-react';
import { INFINITE_SECTORS } from '../engine/infiniteEngine';
import { SIM_THEME_WARNING_TEXT } from '../engine/types';

interface CreateStockModalProps {
  prefillName?: string;
  currency: string;
  onCreate: (params: {
    name: string;
    code: string;
    sector: string;
    initialPrice: number;
    volatilityLevel: 'low' | 'medium' | 'high';
    isSimulatedTheme: boolean;
  }) => void;
  onClose: () => void;
}

export function CreateStockModal({
  prefillName = '',
  currency,
  onCreate,
  onClose,
}: CreateStockModalProps) {
  const [name, setName] = useState(prefillName);
  const [code, setCode] = useState(`SIM${Math.floor(10000 + Math.random() * 89999)}`);
  const [sector, setSector] = useState<string>(INFINITE_SECTORS[0]);
  const [initialPrice, setInitialPrice] = useState('50');
  const [volatilityLevel, setVolatilityLevel] = useState<'low' | 'medium' | 'high'>('medium');
  const [isSimulatedTheme, setIsSimulatedTheme] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const price = Number(initialPrice);
    if (!name.trim()) {
      setError('请填写股票或模拟题材名称。');
      return;
    }
    if (!code.trim()) {
      setError('请填写代码标识。');
      return;
    }
    if (!Number.isFinite(price) || price < 1) {
      setError('初始模拟价格需为大于等于 1 的数字。');
      return;
    }
    onCreate({
      name: name.trim(),
      code: code.trim().toUpperCase(),
      sector,
      initialPrice: price,
      volatilityLevel,
      isSimulatedTheme,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d1520]/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-[26px] border border-black/[0.08] bg-white p-5 shadow-[0_24px_60px_rgba(15,23,42,0.24)] sm:p-6">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-[18px] font-semibold text-[#1d1d1f]">创建虚构模拟股 / 模拟题材</h2>
            <p className="mt-0.5 text-[12px] text-[#5f6368]">
              无限模拟支持创建任意数量的虚构标的（币种 {currency}）。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭创建弹窗"
            className="ssg-btn inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[#7b8088] hover:bg-black/[0.06]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-[12.5px]">
          <div>
            <label htmlFor="cs-name" className="mb-1 block font-medium text-[#334155]">
              名称 *
            </label>
            <input
              id="cs-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如 澄海精密"
              className="min-h-[38px] w-full rounded-xl border border-black/[0.12] px-3"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="cs-code" className="mb-1 block font-medium text-[#334155]">
                代码标识 *
              </label>
              <input
                id="cs-code"
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="ssg-num min-h-[38px] w-full rounded-xl border border-black/[0.12] px-3"
              />
            </div>
            <div>
              <label htmlFor="cs-price" className="mb-1 block font-medium text-[#334155]">
                起始模拟价
              </label>
              <input
                id="cs-price"
                type="number"
                step="0.01"
                min="1"
                value={initialPrice}
                onChange={(e) => setInitialPrice(e.target.value)}
                className="ssg-num min-h-[38px] w-full rounded-xl border border-black/[0.12] px-3"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="cs-sector" className="mb-1 block font-medium text-[#334155]">
                所属行业
              </label>
              <select
                id="cs-sector"
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                className="min-h-[38px] w-full rounded-xl border border-black/[0.12] bg-white px-3"
              >
                {INFINITE_SECTORS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="cs-vol" className="mb-1 block font-medium text-[#334155]">
                波动风格
              </label>
              <select
                id="cs-vol"
                value={volatilityLevel}
                onChange={(e) => setVolatilityLevel(e.target.value as 'low' | 'medium' | 'high')}
                className="min-h-[38px] w-full rounded-xl border border-black/[0.12] bg-white px-3"
              >
                <option value="low">稳健（低波动）</option>
                <option value="medium">均衡（中波动）</option>
                <option value="high">活跃（高波动）</option>
              </select>
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-50 p-3 text-[11.5px] text-amber-900">
            <input
              type="checkbox"
              checked={isSimulatedTheme}
              onChange={(e) => setIsSimulatedTheme(e.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 accent-amber-600"
            />
            <span>
              <strong>使用真实公司名称/代码作为模拟题材</strong>
              <span className="mt-0.5 block opacity-90">{SIM_THEME_WARNING_TEXT}</span>
            </span>
          </label>

          {error && (
            <div className="flex items-center gap-1.5 text-[12px] text-rose-700">
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="ssg-btn min-h-[38px] cursor-pointer rounded-full border border-black/[0.1] bg-white px-4 font-medium text-[#5f6368]"
            >
              取消
            </button>
            <button
              type="submit"
              className="ssg-btn min-h-[38px] cursor-pointer rounded-full bg-[#0071e3] px-5 font-semibold text-white hover:bg-[#0077ed]"
            >
              确认创建
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
