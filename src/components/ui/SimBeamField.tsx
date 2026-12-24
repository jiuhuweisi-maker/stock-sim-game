import { useState, type ReactNode } from 'react';

export interface SimBeamFieldProps {
  children: ReactNode;
  radiusClass?: string;
  className?: string;
}

/**
 * 与主站 BeamField 一致的输入框聚焦单次扫光容器（零外部依赖，失焦恢复安静）。
 */
export function SimBeamField({
  children,
  radiusClass = 'rounded-xl',
  className = '',
}: SimBeamFieldProps) {
  const [focused, setFocused] = useState(false);
  const [sweepKey, setSweepKey] = useState(0);

  return (
    <div
      onFocusCapture={() => {
        if (!focused) {
          setFocused(true);
          setSweepKey((k) => k + 1);
        }
      }}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setFocused(false);
        }
      }}
      data-beam-field="true"
      data-beam-focused={focused ? 'true' : 'false'}
      className={`relative ${radiusClass} ${className}`}
    >
      {children}
      {focused && (
        <span
          key={sweepKey}
          aria-hidden="true"
          className={`ssg-beam-sweep pointer-events-none absolute -inset-[1px] z-20 ${radiusClass}`}
        />
      )}
    </div>
  );
}
