import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';

const THUMB_SIZE = 20;

export interface SimSliderProps {
  min: number;
  max: number;
  step?: number;
  value: number;
  disabled?: boolean;
  onValueChange: (value: number) => void;
  formatTooltip?: (value: number) => string;
  ariaLabel?: string;
  className?: string;
}

/**
 * Apple 质感液态弹性滑杆（零外部依赖）：
 * - 底层保留真实原生 `<input type="range">`，完整支持键盘、触屏、触控笔与读屏。
 * - 拖动时轨道平滑加粗（5px -> 7px），thumb 弹簧微扩并带有柔和弹性光晕与数值/日期气泡。
 * - 支持在滑杆上滚动鼠标滑轮精细 ±1 步进调节。
 */
export function SimSlider({
  min,
  max,
  step = 1,
  value,
  disabled = false,
  onValueChange,
  formatTooltip,
  ariaLabel,
  className = '',
}: SimSliderProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  const safeVal = Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
  const ratio = max > min ? (safeVal - min) / (max - min) : 0;

  const measure = useCallback(() => {
    const el = rootRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setWidth((prev) => (Math.abs(prev - rect.width) < 0.5 ? prev : rect.width));
  }, []);

  useEffect(() => {
    measure();
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    });
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure]);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (disabled || max <= min) return;
    if (Math.abs(e.deltaY) < 2 && Math.abs(e.deltaX) < 2) return;
    e.preventDefault();
    const delta = e.deltaY !== 0 ? (e.deltaY < 0 ? 1 : -1) : (e.deltaX > 0 ? 1 : -1);
    const next = Math.max(min, Math.min(max, safeVal + delta * step));
    if (next !== safeVal) {
      onValueChange(next);
    }
  };

  const travel = Math.max(0, width - THUMB_SIZE);
  const thumbX = ratio * travel;
  const centerX = thumbX + THUMB_SIZE / 2;
  const trackHeight = dragging || hovered ? 7 : 5;
  const tooltipText = formatTooltip ? formatTooltip(safeVal) : null;
  const showTooltip = (dragging || hovered) && Boolean(tooltipText) && !disabled;

  return (
    <div
      ref={rootRef}
      data-sim-slider="true"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onWheel={handleWheel}
      className={`relative h-8 flex-1 select-none ${disabled ? 'opacity-45' : ''} ${className}`}
    >
      {/* 轨道与精准对齐圆心的进度条 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 overflow-hidden rounded-full bg-black/[0.10]"
        style={{
          height: trackHeight,
          transition: 'height 140ms ease-out',
        }}
      >
        <div
          className="h-full rounded-full bg-[#0f766e]"
          style={{
            width: width > 0 ? Math.max(0, centerX) : `${ratio * 100}%`,
          }}
        />
      </div>

      {/* 弹簧跟随 thumb + 柔光晕 */}
      <motion.div
        aria-hidden="true"
        animate={{
          x: thumbX,
          scale: dragging ? 1.18 : hovered ? 1.08 : 1,
        }}
        transition={{
          x: { type: 'spring', stiffness: 460, damping: 32, mass: 0.45 },
          scale: { type: 'spring', stiffness: 440, damping: 28 },
        }}
        className={`ssg-slider-thumb pointer-events-none absolute left-0 top-1/2 -mt-[10px] h-5 w-5 rounded-full bg-[#0f766e] shadow-[0_2px_10px_rgba(15,118,110,0.34)] ring-2 ring-white ${
          focused ? 'outline-2 outline-offset-2 outline-[#0071e3]' : ''
        }`}
      >
        <span
          className="absolute -inset-2 rounded-full bg-[#0f766e]/20 transition-opacity duration-150"
          style={{ opacity: dragging ? 1 : hovered ? 0.5 : 0 }}
        />
      </motion.div>

      {/* 拖动/悬停日期气泡 */}
      <AnimatePresence>
        {showTooltip && (
          <motion.div
            key="sim-slider-tip"
            aria-hidden="true"
            initial={{ opacity: 0, scale: 0.88, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 2 }}
            transition={{ type: 'spring', stiffness: 520, damping: 34, mass: 0.5 }}
            style={{
              left: Math.max(36, Math.min(Math.max(36, width - 36), centerX)),
            }}
            className="pointer-events-none absolute -top-8 z-20 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#1d1e26] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-white shadow-md"
          >
            {tooltipText}
          </motion.div>
        )}
      </AnimatePresence>

      {/* 真实原生 range 控件 */}
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={safeVal}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => onValueChange(Number(e.target.value))}
        onFocus={(e) => setFocused(e.currentTarget.matches(':focus-visible'))}
        onBlur={() => setFocused(false)}
        onPointerDown={() => setDragging(true)}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        className="absolute inset-0 z-10 m-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
      />
    </div>
  );
}
