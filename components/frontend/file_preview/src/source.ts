import type { ReactNode } from "react";
import { validateLabels, type Labels } from "./labels";

type Kind = "image" | "audio" | "video" | "pdf";
type Reason = "blocked" | "unsupported" | "error";

export type FilePreviewProps = {
  source: File | Blob | { url: string; type: string };
  name: string;
  className?: string;
  labels?: Labels;
  allowUrl?: (url: URL) => boolean;
  trustedPdf?: { blob: Blob; verified: true };
  download?: boolean;
  renderPreview?: (preview: { kind: Kind; name: string; content: ReactNode }) => ReactNode;
  renderFallback?: (fallback: { name: string; reason: Reason }) => ReactNode;
};

export type Approved = { kind: Kind; resource: Blob | string };

const formats = new Map<string, Kind>([
  ["image/png", "image"], ["image/jpeg", "image"], ["image/gif", "image"], ["image/webp", "image"],
  ["audio/mpeg", "audio"], ["audio/mp3", "audio"], ["audio/wav", "audio"],
  ["audio/x-wav", "audio"], ["audio/wave", "audio"], ["audio/vnd.wave", "audio"],
  ["video/mp4", "video"], ["video/webm", "video"],
  ["application/pdf", "pdf"],
]);

function validate({ name, className, download, allowUrl, renderPreview, renderFallback }: FilePreviewProps) {
  if (typeof name !== "string" || !name.trim()) throw new TypeError("FilePreview requires a name");
  if (className !== undefined && typeof className !== "string") throw new TypeError("Invalid className");
  if (download !== undefined && typeof download !== "boolean") throw new TypeError("Invalid download");
  for (const callback of [allowUrl, renderPreview, renderFallback]) {
    if (callback !== undefined && typeof callback !== "function") throw new TypeError("Invalid callback");
  }
}

function approvedUrl(raw: string, allow: NonNullable<FilePreviewProps["allowUrl"]>) {
  const url = new URL(raw);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.username || url.password ||
      !(url.protocol === "https:" || (url.protocol === "http:" && loopback))) return;
  // Preserve exactly the normalized address submitted for approval.
  const href = url.href;
  if (allow(url) === true) return href;
}

function localBlob(source: FilePreviewProps["source"]) {
  try {
    // The native getter checks the Blob brand across windows and ignores a shadowing type.
    const type: string = Reflect.get(Blob.prototype, "type", source);
    return { blob: source as Blob, type };
  } catch {
    return undefined;
  }
}

export function resolve(props: FilePreviewProps): Approved | { reason: Reason } {
  validate(props);
  validateLabels(props.labels);
  const { source, trustedPdf, allowUrl } = props;
  const blocked = { reason: "blocked" } as const;
  try {
    if (!source || typeof source !== "object") return blocked;
    const local = localBlob(source);
    const type = local ? local.type : source.type;
    if (typeof type !== "string") return blocked;
    const mime = type.toLowerCase();
    const kind = formats.get(mime.split(";", 1)[0].trim());
    if (!kind) return { reason: "unsupported" };
    if (kind === "pdf" && (mime !== "application/pdf" || !local ||
        trustedPdf?.verified !== true || trustedPdf.blob !== local.blob)) return blocked;
    if (local) return { kind, resource: local.blob };
    if (!allowUrl || !("url" in source) || typeof source.url !== "string") return blocked;
    const resource = approvedUrl(source.url, allowUrl);
    return resource ? { kind, resource } : blocked;
  } catch {
    return blocked;
  }
}
