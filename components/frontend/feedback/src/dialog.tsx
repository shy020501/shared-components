import { useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactElement, type ReactNode } from "react";

type DialogProps = {
  open: boolean;
  title: string;
  children?: ReactNode;
  className?: string;
};

type DialogContent = { title: ReactElement; body: ReactElement };

export type ModalProps = DialogProps & {
  onClose: () => void;
  closeLabel?: string;
  renderContent?: (parts: DialogContent & { closeButton: ReactElement }) => ReactNode;
};

export type ConfirmDialogProps = DialogProps & {
  onCancel: () => void;
  onConfirm: () => void;
  cancelLabel?: string;
  confirmLabel?: string;
  renderContent?: (parts: DialogContent & { cancelButton: ReactElement; confirmButton: ReactElement }) => ReactNode;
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

function Dialog({ title, children, className = "", onClose, describeBody, render }: DialogProps & {
  onClose: () => void;
  describeBody?: boolean;
  render: (parts: DialogContent) => ReactNode;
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
      aria-modal="true" aria-labelledby={titleId} aria-describedby={describeBody ? bodyId : undefined}
      onKeyDown={cycleFocus}
      onCancel={event => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}>
      {render({
        title: <h2 id={titleId} className="sc-feedback-title">{title}</h2>,
        body: <div id={bodyId}>{children}</div>,
      })}
    </dialog>
  );
}

function defaultContent({ title, body }: DialogContent, close: ReactElement, confirm?: ReactElement) {
  return (
    <>
      {title}
      {body}
      <div className="sc-feedback-actions">{close}{confirm}</div>
    </>
  );
}

export function Modal({ closeLabel = "닫기", renderContent, ...props }: ModalProps) {
  if (!props.open) return null;
  const closeButton = (
    <button type="button" className="sc-feedback-button" onClick={props.onClose}>{closeLabel}</button>
  );
  return <Dialog {...props} render={parts => renderContent
    ? renderContent({ ...parts, closeButton })
    : defaultContent(parts, closeButton)} />;
}

export function ConfirmDialog({
  onCancel, onConfirm, cancelLabel = "취소", confirmLabel = "확인", renderContent, ...props
}: ConfirmDialogProps) {
  if (!props.open) return null;
  const cancelButton = (
    <button type="button" className="sc-feedback-button" onClick={onCancel}>{cancelLabel}</button>
  );
  const confirmButton = (
    <button type="button" className="sc-feedback-button sc-feedback-primary" onClick={onConfirm}>
      {confirmLabel}
    </button>
  );
  return <Dialog {...props} onClose={onCancel} describeBody render={parts => renderContent
    ? renderContent({ ...parts, cancelButton, confirmButton })
    : defaultContent(parts, cancelButton, confirmButton)} />;
}
