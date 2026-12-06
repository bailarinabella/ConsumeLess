import { useEffect, useId, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ModalShellProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  maxWidthClass?: string;
}

// Registro simple de modales apilados para evitar duplicar la capa azulada (--cl-ov)
const activeModalStack: string[] = [];
const stackListeners = new Set<() => void>();

function notifyStackChange() {
  for (const listener of stackListeners) {
    listener();
  }
}

export function ModalShell({
  title,
  onClose,
  children,
  maxWidthClass = 'max-w-[560px]',
}: ModalShellProps) {
  const modalId = useId();
  const [isTopModal, setIsTopModal] = useState(true);

  useEffect(() => {
    activeModalStack.push(modalId);
    const sync = () => {
      setIsTopModal(activeModalStack[activeModalStack.length - 1] === modalId);
    };
    stackListeners.add(sync);
    notifyStackChange();

    return () => {
      stackListeners.delete(sync);
      const idx = activeModalStack.lastIndexOf(modalId);
      if (idx !== -1) activeModalStack.splice(idx, 1);
      notifyStackChange();
    };
  }, [modalId]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && activeModalStack[activeModalStack.length - 1] === modalId) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [modalId, onClose]);

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end justify-center min-[900px]:items-center min-[900px]:p-4 ${
        isTopModal
          ? 'bg-[var(--cl-ov)] backdrop-blur-[2px]'
          : 'pointer-events-none bg-transparent'
      }`}
      onClick={(e) => {
        if (isTopModal && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`max-h-[92vh] w-full overflow-y-auto rounded-t-[24px] bg-[var(--cl-bg)] p-5 shadow-2xl min-[900px]:rounded-[24px] ${maxWidthClass} ${
          isTopModal ? 'pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-[17px] font-bold text-[var(--cl-ink)]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="grid min-h-[44px] min-w-[44px] place-items-center rounded-[12px] bg-[var(--cl-soft)] text-[var(--cl-ink)] transition-opacity hover:opacity-80"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
