import { ArrowLeft, Database, Flag, RotateCcw, TrendingUp, AlertTriangle } from 'lucide-react';
import {
  HISTORICAL_BADGE_TEXT,
  INFINITE_BADGE_TEXT,
  type GameMode,
  type SessionState,
} from '../engine/types';

interface TopHeaderProps {
  session: SessionState;
  showExitButton: boolean;
  onExit?: () => void;
  onSwitchMode: (mode: GameMode) => void;
  onOpenDataModal: () => void;
  onFinishSession: () => void;
  onRestartSession: () => void;
}

export function TopHeader({
  session,
  showExitButton,
  onExit,
  onSwitchMode,
  onOpenDataModal,
  onFinishSession,
  onRestartSession,
}: TopHeaderProps) {
  const isHistorical = session.mode === 'historical';

  return (
    <header className="ssg-card px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          {showExitButton && onExit && (
            <button
              type="button"
              onClick={onExit}
              className="ssg-btn inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-full border border-black/[0.09] bg-white px-3 text-[12px] font-medium text-[#1d1d1f] hover:bg-[#f5f6fa]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>返回</span>
            </button>
          )}
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0071e3] text-white shadow-xs">
            <TrendingUp className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-[16px] font-semibold tracking-tight text-[#1d1d1f] sm:text-[17px]">
                股票模拟交易台
              </h1>
              <span className="rounded-full bg-[#f1f5f9] px-2 py-0.5 text-[10.5px] font-semibold text-[#334155]">
                {session.currency} 现金账户
              </span>
              {session.branchFrom && (
                <span className="rounded-full bg-sky-500/12 px-2 py-0.5 text-[10.5px] font-medium text-sky-800">
                  独立分支
                </span>
              )}
            </div>
            <p className="ssg-num text-[11px] text-[#7b8088]">
              {isHistorical
                ? `历史回放 · 第 ${session.revealedIndex + 1} / ${session.totalAvailableDays ?? session.revealedIndex + 1} 交易日`
                : `无限模拟 · 第 ${session.revealedIndex + 1} 日（种子 ${session.seed}）`}
            </p>
          </div>
        </div>

        {/* 双模式切换 */}
        <div
          className="inline-flex rounded-full bg-black/[0.06] p-1"
          role="tablist"
          aria-label="玩法模式切换"
        >
          <button
            type="button"
            role="tab"
            aria-selected={isHistorical}
            onClick={() => onSwitchMode('historical')}
            className={`ssg-btn min-h-[32px] cursor-pointer rounded-full px-3.5 text-[12px] font-semibold ${
              isHistorical ? 'bg-white text-[#1d1d1f] shadow-xs' : 'text-[#5f6368] hover:text-[#1d1d1f]'
            }`}
          >
            历史走势回放
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!isHistorical}
            onClick={() => onSwitchMode('infinite')}
            className={`ssg-btn min-h-[32px] cursor-pointer rounded-full px-3.5 text-[12px] font-semibold ${
              !isHistorical ? 'bg-white text-[#1d1d1f] shadow-xs' : 'text-[#5f6368] hover:text-[#1d1d1f]'
            }`}
          >
            无限模拟
          </button>
        </div>

        {/* 工具按钮 */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenDataModal}
            className="ssg-btn inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full border border-black/[0.09] bg-white px-3 text-[12px] font-medium text-[#1d1d1f] hover:bg-[#f5f6fa]"
          >
            <Database className="h-3.5 w-3.5 text-[#0071e3]" />
            <span>数据源 / CSV</span>
          </button>
          {session.status === 'active' && (
            <button
              type="button"
              onClick={onFinishSession}
              className="ssg-btn inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full border border-black/[0.09] bg-white px-3 text-[12px] font-medium text-[#1d1d1f] hover:bg-[#f5f6fa]"
            >
              <Flag className="h-3.5 w-3.5 text-emerald-600" />
              <span>结束回顾</span>
            </button>
          )}
          <button
            type="button"
            onClick={onRestartSession}
            className="ssg-btn inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full border border-black/[0.09] bg-white px-3 text-[12px] font-medium text-[#5f6368] hover:bg-[#f5f6fa] hover:text-[#1d1d1f]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>新开局</span>
          </button>
        </div>
      </div>

      {/* 常驻数据性质与合规标识 */}
      <div
        className={`mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-[11.5px] font-medium ${
          isHistorical
            ? 'border-emerald-500/20 bg-emerald-50/80 text-emerald-900'
            : 'border-amber-500/25 bg-amber-50/85 text-amber-900'
        }`}
      >
        <div className="flex items-center gap-1.5">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{isHistorical ? HISTORICAL_BADGE_TEXT : INFINITE_BADGE_TEXT}</span>
        </div>
        <span className="text-[11px] opacity-80">
          {isHistorical
            ? '不叠加虚构历史新闻 · 单局单币种'
            : '按需逐日生成 · 无天数上限 · 自动保存至 IndexedDB'}
        </span>
      </div>
    </header>
  );
}
