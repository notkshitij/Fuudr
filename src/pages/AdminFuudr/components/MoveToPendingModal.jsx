import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, RotateCcw } from 'lucide-react';

export function MoveToPendingModal({ open, title, description, loading = false, onCancel, onConfirm }) {
  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = event => {
      if (event.key === 'Escape' && !loading) onCancel();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, loading, onCancel]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      onMouseDown={event => {
        if (event.target === event.currentTarget && !loading) onCancel();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="move-to-pending-title"
        className="font-outfit w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-[12px] bg-amber-50 text-amber-600 ring-1 ring-amber-200">
          <RotateCcw size={18} />
        </div>
        <h2 id="move-to-pending-title" className="text-lg font-bold text-slate-900">
          {title || 'Move to Pending?'}
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
          {description || 'Are you sure you want to move this item back to Pending for review?'}
        </p>
        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="rounded-[10px] border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className="inline-flex items-center gap-2 rounded-[10px] bg-amber-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-700 disabled:opacity-50"
          >
            {loading && <Loader2 size={14} className="animate-spin" />}
            Confirm
          </button>
        </div>
      </section>
    </div>,
    document.body
  );
}
