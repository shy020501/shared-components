import type { ReactNode } from "react";

export type Tone = "info" | "success" | "warning" | "error";

export type AlertProps = {
  children: ReactNode;
  tone?: Tone;
  className?: string;
};

export function Alert({ tone = "info", children, className = "" }: AlertProps) {
  return (
    <div className={`sc-feedback-notice ${className}`} data-tone={tone}
      role={tone === "error" ? "alert" : "status"} aria-atomic="true">
      {children}
    </div>
  );
}

export type LoadingProps = { label?: string; className?: string };

export function Loading({ label = "불러오는 중", className = "" }: LoadingProps) {
  return (
    <div role="status" aria-atomic="true" className={`sc-feedback-loading ${className}`}>
      <span aria-hidden="true" className="sc-feedback-spinner" />
      {label}
    </div>
  );
}

export type EmptyStateProps = { title: string; action?: ReactNode; className?: string };

export function EmptyState({ title, action, className = "" }: EmptyStateProps) {
  return (
    <div className={`sc-feedback-empty ${className}`}>
      <div role="status" aria-atomic="true">{title}</div>
      {action}
    </div>
  );
}
