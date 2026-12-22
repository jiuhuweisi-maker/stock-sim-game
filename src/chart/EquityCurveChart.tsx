import { useEffect, useRef, useState } from 'react';
import { drawEquityLineChart } from './chartEngine';
import type { EquitySnapshot } from '../engine/types';

interface EquityCurveChartProps {
  points: EquitySnapshot[];
  height?: number;
}

export function EquityCurveChart({ points, height = 190 }: EquityCurveChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [width, setWidth] = useState(520);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) setWidth(Math.floor(rect.width));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawEquityLineChart(ctx, width, height, points);
  }, [points, width, height]);

  return (
    <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0d171f] p-3">
      <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] text-slate-300">
        <span className="font-medium text-slate-100">本局累计收益率曲线（模拟交易）</span>
        <span className="ssg-num text-slate-400">共 {points.length} 个交易日快照</span>
      </div>
      <div ref={containerRef} style={{ height }} className="w-full">
        <canvas ref={canvasRef} className="block h-full w-full" aria-label="本局累计收益率曲线图" />
      </div>
    </div>
  );
}
