import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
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

type Toast = Required<ToastOptions> & { id: number; dismiss: () => void };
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

  useEffect(() => {
    if (!durationMs || focused) return;
    const timer = window.setTimeout(dismiss, durationMs);
    return () => window.clearTimeout(timer);
  }, [durationMs, focused, dismiss]);

  return (
    <div className={`sc-feedback-notice sc-feedback-toast ${className}`} data-tone={tone}>
      <span>{message}</span>
      <button type="button" className="sc-feedback-button" aria-label={`${label} ${message}`}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onClick={dismiss}>
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}

export function ToastProvider({ children, className = "", dismissLabel = "알림 닫기" }: ToastProviderProps) {
  const [items, setItems] = useState<Toast[]>([]);
  const next = useRef(0);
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
      const toast = { id, message, tone, durationMs, className, dismiss };
      setItems(current => [...current, toast]);
      return dismiss;
    },
  }), []);

  return (
    <ToastContext.Provider value={actions}>
      {children}
      <div className={`sc-feedback-stack ${className}`} aria-live="polite"
        aria-relevant="additions" aria-atomic="false">
        {items.map(toast => <Notice key={toast.id} toast={toast} label={dismissLabel} />)}
      </div>
    </ToastContext.Provider>
  );
}
