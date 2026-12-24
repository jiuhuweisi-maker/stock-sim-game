import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';

export interface SimSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SimSelectProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  onValueChange: (value: string) => void;
  options: SimSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

interface MenuCoords {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

/**
 * 与主站 AppSelect 同款的弹簧下拉选择器（零额外依赖）：
 * - createPortal + AnimatePresence，圆角磨砂浮层、滑动高亮底色、勾选动画。
 * - 自动检测上下空间翻转展开方向，完整键盘 Arrow/Home/End/Enter/Space/Escape 支持。
 * - 不锁 body 滚动条、不触发页面跳动。
 */
export function SimSelect({
  id,
  ariaLabel,
  value,
  onValueChange,
  options,
  placeholder = '请选择',
  disabled = false,
  size = 'md',
  className = '',
}: SimSelectProps) {
  const autoId = useId();
  const listboxId = `${autoId}-listbox`;
  const highlightLayoutId = `${autoId}-highlight`;

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const [activeIdx, setActiveIdx] = useState<number>(() =>
    Math.max(0, options.findIndex((o) => o.value === value))
  );

  const isSm = size === 'sm';
  const selected = options.find((o) => o.value === value);

  const updateCoords = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = 6;
    const margin = 10;
    const spaceBelow = window.innerHeight - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;
    const estimatedHeight = Math.min(280, options.length * 36 + 12);

    const openUp = spaceBelow < Math.min(160, estimatedHeight) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(280, openUp ? spaceAbove : spaceBelow));
    const width = Math.max(rect.width, isSm ? 132 : 168);
    const maxLeft = Math.max(margin, window.innerWidth - width - margin);
    const left = Math.min(Math.max(margin, rect.left), maxLeft);

    setCoords({
      top: openUp ? rect.top - gap : rect.bottom + gap,
      left,
      width,
      maxHeight,
      placement: openUp ? 'top' : 'bottom',
    });
  }, [options.length, isSm]);

  useLayoutEffect(() => {
    if (!open) return;
    updateCoords();
  }, [open, updateCoords]);

  useEffect(() => {
    if (!open) return;
    const idx = options.findIndex((o) => o.value === value && !o.disabled);
    if (idx >= 0) setActiveIdx(idx);

    const onOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'Tab') {
        setOpen(false);
      }
    };

    window.addEventListener('pointerdown', onOutside, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', updateCoords);
    window.addEventListener('scroll', updateCoords, true);

    return () => {
      window.removeEventListener('pointerdown', onOutside, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updateCoords);
      window.removeEventListener('scroll', updateCoords, true);
    };
  }, [open, options, value, updateCoords]);

  const selectIndex = (idx: number) => {
    const opt = options[idx];
    if (!opt || opt.disabled) return;
    onValueChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const moveActive = (delta: number) => {
    if (options.length === 0) return;
    let next = activeIdx;
    for (let i = 0; i < options.length; i += 1) {
      next = (next + delta + options.length) % options.length;
      if (!options[next].disabled) {
        setActiveIdx(next);
        break;
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const cur = options.findIndex((o) => o.value === value && !o.disabled);
        setActiveIdx(cur >= 0 ? cur : 0);
        setOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveActive(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveActive(-1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      const first = options.findIndex((o) => !o.disabled);
      if (first >= 0) setActiveIdx(first);
    } else if (e.key === 'End') {
      e.preventDefault();
      for (let i = options.length - 1; i >= 0; i -= 1) {
        if (!options[i].disabled) {
          setActiveIdx(i);
          break;
        }
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      selectIndex(activeIdx);
    }
  };

  const menuNode = (
    <AnimatePresence>
      {open && coords && (
        <motion.div
          ref={menuRef}
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          initial={{
            opacity: 0,
            scale: 0.96,
            y: coords.placement === 'bottom' ? -6 : 6,
          }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{
            opacity: 0,
            scale: 0.97,
            y: coords.placement === 'bottom' ? -4 : 4,
          }}
          transition={{ type: 'spring', stiffness: 520, damping: 36, mass: 0.6 }}
          style={{
            position: 'fixed',
            top: coords.top,
            left: coords.left,
            width: coords.width,
            maxHeight: coords.maxHeight,
            transformOrigin: coords.placement === 'bottom' ? 'top center' : 'bottom center',
            transform: coords.placement === 'top' ? 'translateY(-100%)' : undefined,
          }}
          className="z-50 overflow-y-auto rounded-[16px] border border-black/[0.08] bg-white/96 p-1.5 text-[#1d1e26] shadow-[0_18px_46px_rgba(15,23,42,0.14),0_2px_8px_rgba(15,23,42,0.06)] backdrop-blur-2xl"
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isHighlighted = idx === activeIdx;
            return (
              <motion.div
                key={opt.value}
                role="option"
                aria-selected={isSelected}
                aria-disabled={opt.disabled || undefined}
                initial={{ opacity: 0, y: -3 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.14, delay: Math.min(idx * 0.015, 0.09) }}
                onMouseEnter={() => {
                  if (!opt.disabled) setActiveIdx(idx);
                }}
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => selectIndex(idx)}
                className={`relative z-0 flex min-h-[34px] cursor-pointer select-none items-center justify-between gap-2.5 rounded-[10px] px-2.5 py-1.5 text-[12.5px] transition-colors ${
                  opt.disabled ? 'pointer-events-none opacity-40' : ''
                } ${isSelected ? 'font-semibold text-[#0f766e]' : 'text-[#1d1e26]'}`}
              >
                {isHighlighted && !opt.disabled && (
                  <motion.span
                    aria-hidden="true"
                    layoutId={highlightLayoutId}
                    transition={{ type: 'spring', stiffness: 520, damping: 38, mass: 0.55 }}
                    className="pointer-events-none absolute inset-0 -z-10 rounded-[10px] bg-black/[0.055]"
                  />
                )}
                <span className="truncate">{opt.label}</span>
                {isSelected && (
                  <motion.span
                    initial={{ scale: 0.6, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 500, damping: 26 }}
                  >
                    <Check className="h-3.5 w-3.5 shrink-0 text-[#0f766e]" />
                  </motion.span>
                )}
              </motion.div>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        disabled={disabled}
        data-state={open ? 'open' : 'closed'}
        onClick={() => {
          if (disabled) return;
          if (!open) {
            const cur = options.findIndex((o) => o.value === value && !o.disabled);
            setActiveIdx(cur >= 0 ? cur : 0);
          }
          setOpen((v) => !v);
        }}
        onKeyDown={handleKeyDown}
        className={`ssg-btn group inline-flex cursor-pointer items-center justify-between gap-2 whitespace-nowrap border border-black/[0.09] bg-[#f5f5f2] text-[#1d1e26] outline-none hover:border-black/[0.16] hover:bg-white focus-visible:border-[#0071e3] focus-visible:ring-2 focus-visible:ring-[#0071e3]/25 data-[state=open]:border-[#0071e3] data-[state=open]:bg-white ${
          isSm
            ? 'min-h-[34px] rounded-full px-3 text-[11.5px] font-medium'
            : 'min-h-[38px] w-full rounded-[12px] px-3 text-[12.5px]'
        } ${className}`}
      >
        <span className="truncate">{selected?.label || placeholder}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#585b68] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {typeof document !== 'undefined' && createPortal(menuNode, document.body)}
    </>
  );
}
