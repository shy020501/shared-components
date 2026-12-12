import {
  createContext, createRef, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type ReactNode, type RefObject,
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
};

type Toast = Required<ToastOptions> & {
  id: number;
  button: RefObject<HTMLButtonElement | null>;
  dismiss: () => void;
  beforeRemoval: () => void;
};
type ToastActions = { push: (options: ToastOptions) => () => void };
const ToastContext = createContext<ToastActions | null>(null);

export function useToast(): ToastActions {
  const actions = useContext(ToastContext);
  if (!actions) throw new Error("useToast requires ToastProvider");
  return actions;
}

function Notice({ toast, label }: { toast: Toast; label: string }) {
  const { message, tone, durationMs, className, dismiss } = toast;
  const [focused, setFocused] = useState(false);

  // A transition can delay dismissal across unrelated commits. Check focus
  // only when React is about to detach this notice's button.
  useLayoutEffect(() => toast.beforeRemoval, [toast]);

  useEffect(() => {
    if (!durationMs || focused) return;
    const timer = window.setTimeout(dismiss, durationMs);
    return () => window.clearTimeout(timer);
  }, [durationMs, focused, dismiss]);

  return (
    <div className={`sc-feedback-notice sc-feedback-toast ${className}`} data-tone={tone}>
      <span>{message}</span>
      <button ref={toast.button} type="button" className="sc-feedback-button" aria-label={`${label} ${message}`}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onClick={dismiss}>
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}

export function ToastProvider({ children, className = "", dismissLabel = "알림 닫기" }: ToastProviderProps) {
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
      const button = createRef<HTMLButtonElement>();
      const dismiss = () => setItems(current => current.filter(item => item.id !== id));
      const beforeRemoval = () => {
        const active = button.current;
        if (active && active === active.ownerDocument.activeElement) {
          pendingFocus.current = { id, fallback: entry.current };
        }
      };
      const toast = { id, button, message, tone, durationMs, className, dismiss, beforeRemoval };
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
        {items.map(toast => <Notice key={toast.id} toast={toast} label={dismissLabel} />)}
      </div>
    </ToastContext.Provider>
  );
}
