import { Activity, useLayoutEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { FilePreview, type FilePreviewProps } from "@shared-components/file-preview";

const root = createRoot(document.getElementById("test-host")!);
export const counts = { mounted: 0, cleaned: 0, previews: 0, fallbacks: 0 };

function Layout({ children }: { children: ReactNode }) {
  useLayoutEffect(() => {
    counts.mounted++;
    return () => { counts.cleaned++; };
  }, []);
  return <article style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr)" }}>
    <strong>첨부 자료</strong>{children}
  </article>;
}

export function show(options: FilePreviewProps | null, custom: boolean, hidden = false) {
  const slots: Partial<FilePreviewProps> = custom ? {
    className: "host",
    renderPreview: ({ content }) => {
      counts.previews++;
      return <Layout>{content}</Layout>;
    },
    renderFallback: ({ name, reason }) => {
      counts.fallbacks++;
      return <p>{name} · {reason} · 재선택</p>;
    },
  } : {};
  flushSync(() => root.render(options && <Activity mode={hidden ? "hidden" : "visible"}><FilePreview {...options} {...slots}
    allowUrl={url => url.hostname === "127.0.0.1"} /></Activity>));
}

export function close() {
  root.unmount();
}
