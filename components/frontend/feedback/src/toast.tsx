import {
  createContext, createRef, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type ReactElement, type ReactNode, type RefCallback, type RefObject,
} from "react";
import type { Tone } from "./status";

export type ToastOptions = {
  message: string;
  tone?: Tone;
  durationMs?: number;
  className?: string;
};

export type ToastProviderProps = {
  children: ReactNode;
  className?: string;
  dismissLabel?: string;
  renderToast?: (parts: { message: string; tone: Tone; dismissButton: ReactElement }) => ReactNode;
};

type Toast = Required<ToastOptions> & {
  id: number;
  button: RefObject<HTMLButtonElement | null>;
  dismiss: () => void;
  buttonRef: RefCallback<HTMLButtonElement>;
};
type ToastActions = { push: (options: ToastOptions) => () => void };
const ToastContext = createContext<ToastActions | null>(null);

export function useToast(): ToastActions {
  const actions = useContext(ToastContext);
  if (!actions) throw new Error("useToast requires ToastProvider");
  return actions;
}

function Notice({ toast, label, renderToast }: {
  toast: Toast;
  label: string;
  renderToast: ToastProviderProps["renderToast"];
}) {
  const { message, tone, durationMs, className, dismiss } = toast;
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!durationMs || focused) return;
    const timer = window.setTimeout(dismiss, durationMs);
    return () => window.clearTimeout(timer);
  }, [durationMs, focused, dismiss]);

  const buttonRef = useCallback<RefCallback<HTMLButtonElement>>(node => {
    const cleanup = toast.buttonRef(node);
    // Detach can skip blur. Read focus after restoring it or yielding to the host.
    if (node) setFocused(node === node.ownerDocument.activeElement);
    return cleanup;
  }, [toast]);

  const dismissButton = (
    <button ref={buttonRef} type="button" className="sc-feedback-button" aria-label={`${label} ${message}`}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onClick={dismiss}>
      <span aria-hidden="true">×</span>
    </button>
  );
  return (
    <div className={`sc-feedback-notice ${renderToast ? "" : "sc-feedback-toast"} ${className}`} data-tone={tone}>
      {renderToast ? renderToast({ message, tone, dismissButton }) : <><span>{message}</span>{dismissButton}</>}
    </div>
  );
}

export function ToastProvider({ children, className = "", dismissLabel = "알림 닫기", renderToast }: ToastProviderProps) {
  const [items, setItems] = useState<Toast[]>([]);
  const next = useRef(0);
  const entry = useRef<HTMLElement | null>(null);
  const pendingFocus = useRef<{ id: number; fallback: HTMLElement | null } | null>(null);

  useLayoutEffect(() => {
    const move = pendingFocus.current;
    pendingFocus.current = null;
    if (!move || items.some(item => item.id === move.id)) return;
    // Use surviving IDs so a batch of dismissals cannot shift the target.
    const neighbor = items.find(item => item.id > move.id) ?? items.at(-1);
    const target = neighbor?.button.current ?? move.fallback;
    if (!target?.isConnected) return;
    const doc = target.ownerDocument;
    if (doc.activeElement !== doc.body) return;
    entry.current = neighbor ? move.fallback : null;
    target.focus();
  }, [items]);

  const actions = useMemo<ToastActions>(() => ({
    push({ message, tone = "info", durationMs = 5000, className = "" }) {
      if (typeof message !== "string" || !message.trim()) {
        throw new TypeError("Expected a non-empty toast message");
      }
      if (!Number.isInteger(durationMs) || durationMs < 0 || durationMs > 2147483647) {
        throw new RangeError("Expected durationMs between 0 and 2147483647");
      }
      const id = next.current++;
      const dismiss = () => setItems(current => current.filter(item => item.id !== id));
      const button = createRef<HTMLButtonElement>();
      const buttonRef: RefCallback<HTMLButtonElement> = node => {
        button.current = node;
        if (!node) return;
        // A layout change can reattach this button without changing the queue.
        const move = pendingFocus.current;
        if (move?.id === id) {
          pendingFocus.current = null;
          if (node.ownerDocument.activeElement === node.ownerDocument.body) {
            entry.current = move.fallback;
            node.focus();
          }
        }
        // A transition may delay dismissal. Check focus at actual detach.
        return () => {
          if (node === node.ownerDocument.activeElement) {
            pendingFocus.current = { id, fallback: entry.current };
          }
          button.current = null;
        };
      };
      const toast = { id, button, buttonRef, message, tone, durationMs, className, dismiss };
      setItems(current => [...current, toast]);
      return dismiss;
    },
  }), []);

  return (
    <ToastContext.Provider value={actions}>
      {children}
      <div className={`sc-feedback-stack ${className}`} aria-live="polite"
        aria-relevant="additions" aria-atomic="false"
        onFocus={({ currentTarget, relatedTarget }) => {
          if (relatedTarget instanceof HTMLElement && !currentTarget.contains(relatedTarget)) {
            entry.current = relatedTarget;
          }
        }}
        onBlur={({ currentTarget, relatedTarget }) => {
          if (!(relatedTarget instanceof Node) || !currentTarget.contains(relatedTarget)) entry.current = null;
        }}>
        {items.map(toast => <Notice key={toast.id} toast={toast} label={dismissLabel} renderToast={renderToast} />)}
      </div>
    </ToastContext.Provider>
  );
}
