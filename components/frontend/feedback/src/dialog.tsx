import { useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

type DialogProps = {
  open: boolean;
  title: string;
  children?: ReactNode;
  className?: string;
};

export type ModalProps = DialogProps & {
  onClose: () => void;
  closeLabel?: string;
};

export type ConfirmDialogProps = DialogProps & {
  onCancel: () => void;
  onConfirm: () => void;
  cancelLabel?: string;
  confirmLabel?: string;
};

// showModal makes the rest of the document inert. Wrap at the edges before
// the browser moves focus into its own toolbar. Recheck dynamic controls.
function cycleFocus(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== "Tab" || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
  const dialog = event.currentTarget;
  // An anchor without href can report tabIndex 0 but cannot take focus.
  const candidates = dialog.querySelectorAll<HTMLElement>(
    "a[href], button, input:not([type=hidden]), select, textarea, [tabindex], [contenteditable=true]",
  );
  const controls = Array.from(candidates).filter(element =>
    element.tabIndex >= 0 && !element.matches(":disabled") && !element.closest("[inert]") &&
    element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible"
  );
  const first = controls[0];
  const last = controls.at(-1);
  if (!first || !last) return;
  if (event.target === (event.shiftKey ? first : last) || event.target === dialog) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

function Dialog({ title, children, className = "", onClose, closeLabel = "닫기", confirm }: Omit<ModalProps, "open"> & {
  confirm?: { label: string; action: () => void };
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const bodyId = useId();

  useLayoutEffect(() => {
    const dialog = ref.current!;
    const opener = dialog.ownerDocument.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected && opener !== dialog.ownerDocument.activeElement) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);

  return (
    <dialog ref={ref} className={`sc-feedback-dialog ${className}`}
      aria-modal="true" aria-labelledby={titleId} aria-describedby={confirm ? bodyId : undefined}
      onKeyDown={cycleFocus}
      onCancel={event => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}>
      <h2 id={titleId} className="sc-feedback-title">{title}</h2>
      <div id={bodyId}>{children}</div>
      <div className="sc-feedback-actions">
        <button type="button" className="sc-feedback-button" onClick={onClose}>{closeLabel}</button>
        {confirm && (
          <button type="button" className="sc-feedback-button sc-feedback-primary" onClick={confirm.action}>
            {confirm.label}
          </button>
        )}
      </div>
    </dialog>
  );
}

export function Modal({ open, ...props }: ModalProps) {
  return open ? <Dialog {...props} /> : null;
}

export function ConfirmDialog({
  open, onCancel, onConfirm, cancelLabel = "취소", confirmLabel = "확인", ...props
}: ConfirmDialogProps) {
  return open ? (
    <Dialog {...props} onClose={onCancel} closeLabel={cancelLabel}
      confirm={{ label: confirmLabel, action: onConfirm }} />
  ) : null;
}
