interface ConfirmModalProps {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  title,
  description,
  confirmLabel,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d1520]/45 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-[24px] border border-black/[0.08] bg-white p-6 shadow-[0_20px_50px_rgba(15,23,42,0.22)]">
        <h3 className="text-[17px] font-semibold text-[#1d1d1f]">{title}</h3>
        <p className="mt-2 text-[13px] leading-relaxed text-[#5f6368]">{description}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="ssg-btn min-h-[38px] cursor-pointer rounded-full border border-black/[0.1] bg-white px-4 text-[13px] font-medium text-[#5f6368]"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="ssg-btn min-h-[38px] cursor-pointer rounded-full bg-[#0071e3] px-5 text-[13px] font-semibold text-white hover:bg-[#0077ed]"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
