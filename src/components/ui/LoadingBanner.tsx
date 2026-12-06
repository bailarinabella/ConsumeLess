import { Loader2, X } from 'lucide-react';

interface LoadingBannerProps {
  title: string;
  description?: string;
  onCancel?: () => void;
  cancelLabel?: string;
  compact?: boolean;
}

export function LoadingBanner({
  title,
  description,
  onCancel,
  cancelLabel = 'Cancelar',
  compact = false,
}: LoadingBannerProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={`flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[var(--cl-line)] bg-[var(--cl-soft)] ${
        compact ? 'px-3.5 py-2.5' : 'p-4'
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="cl-grad grid h-9 w-9 shrink-0 place-items-center rounded-full text-white shadow-xs">
          <Loader2 className="h-4 w-4 animate-spin" />
        </div>
        <div className="min-w-0">
          <p className="text-[13px] font-bold text-[var(--cl-ink)]">{title}</p>
          {description && (
            <p className="mt-0.5 text-[12px] text-[var(--cl-mute)]">{description}</p>
          )}
        </div>
      </div>

      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          className="flex min-h-[36px] shrink-0 items-center gap-1 rounded-[10px] border border-[var(--cl-bad)]/50 bg-[var(--cl-card)] px-3 py-1.5 text-[12px] font-bold text-[var(--cl-bad)] transition-opacity hover:opacity-90"
        >
          <X className="h-3.5 w-3.5" />
          <span>{cancelLabel}</span>
        </button>
      )}
    </div>
  );
}
