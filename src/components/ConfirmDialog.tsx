import { useEffect, useId, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import { SketchButton, SketchCard } from './SketchPrimitives';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning' | 'primary';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.returnValue = '';
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      const value = dialog.returnValue;
      dialog.returnValue = '';
      if (value !== 'confirmed' && open) {
        onCancel();
      }
    };

    const handleCancel = (e: Event) => {
      e.preventDefault();
      if (!busy) {
        onCancel();
      }
    };

    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('cancel', handleCancel);
    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('cancel', handleCancel);
    };
  }, [busy, onCancel, open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      {...({ closedby: busy ? 'none' : 'closerequest' } as Record<string, string>)}
    >
      <SketchCard className="p-6">
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-[#FDF6E2]"
          >
            <AlertTriangle className="h-5 w-5 text-ink" />
          </span>
          <div>
            <h1 id={titleId} className="text-lg font-black text-ink">
              {title}
            </h1>
            <p id={descId} className="mt-1.5 text-sm leading-relaxed text-muted">
              {description}
            </p>
          </div>
        </div>

        <form
          method="dialog"
          className="mt-6 flex flex-wrap justify-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            onConfirm();
          }}
        >
          <SketchButton
            type="button"
            variant="secondary"
            autoFocus
            disabled={busy}
            onClick={onCancel}
          >
            {cancelLabel}
          </SketchButton>
          <SketchButton
            type="submit"
            variant={tone}
            loading={busy}
            data-testid="confirm-dialog-submit"
          >
            {confirmLabel}
          </SketchButton>
        </form>
      </SketchCard>
    </dialog>
  );
}
