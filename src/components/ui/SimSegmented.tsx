import { motion } from 'motion/react';
import type { ReactNode } from 'react';

export interface SimSegmentedOption<T extends string> {
  id: T;
  label: ReactNode;
  activeClassName?: string;
}

interface SimSegmentedProps<T extends string> {
  options: SimSegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  layoutId: string;
  ariaLabel: string;
  role?: 'tablist' | 'group';
  tone?: 'light' | 'dark' | 'teal';
  fullWidth?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * 弹簧滑动胶囊 Segmented Control（spring stiffness 340 / damping 30）。
 */
export function SimSegmented<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  ariaLabel,
  role = 'group',
  tone = 'light',
  fullWidth = false,
  size = 'sm',
  className = '',
}: SimSegmentedProps<T>) {
  const isSm = size === 'sm';
  const defaultPillBg =
    tone === 'dark'
      ? 'bg-[#1d1e26] shadow-xs'
      : tone === 'teal'
        ? 'bg-[#0f766e] shadow-xs'
        : 'bg-white shadow-[0_1px_4px_rgba(0,0,0,0.08)]';

  return (
    <div
      role={role}
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-0.5 rounded-full border border-black/[0.06] bg-black/[0.05] p-0.5 ${
        fullWidth ? 'grid w-full' : ''
      } ${className}`}
      style={
        fullWidth
          ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }
          : undefined
      }
    >
      {options.map((opt) => {
        const active = opt.id === value;
        const activeText =
          tone === 'dark' || tone === 'teal' || opt.activeClassName
            ? 'text-white'
            : 'text-[#1d1e26]';
        return (
          <button
            key={opt.id}
            type="button"
            role={role === 'tablist' ? 'tab' : undefined}
            aria-selected={role === 'tablist' ? active : undefined}
            aria-pressed={role === 'group' ? active : undefined}
            onClick={() => onChange(opt.id)}
            className={`ssg-btn relative z-0 inline-flex cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full font-medium ${
              isSm
                ? 'min-h-[30px] px-2.5 text-[11.5px]'
                : 'min-h-[36px] px-3.5 text-[12.5px]'
            } ${active ? activeText : 'text-[#585b68] hover:text-[#1d1e26]'}`}
          >
            {active && (
              <motion.span
                aria-hidden="true"
                layoutId={layoutId}
                transition={{ type: 'spring', stiffness: 340, damping: 30, mass: 0.55 }}
                className={`pointer-events-none absolute inset-0 -z-10 rounded-full ${
                  opt.activeClassName || defaultPillBg
                }`}
              />
            )}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
