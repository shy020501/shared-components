import type { ReactNode } from "react";

type Kind = "image" | "audio" | "video" | "pdf";
type Reason = "blocked" | "unsupported" | "error";

export type FilePreviewProps = {
  source: File | Blob | { url: string; type: string };
  name: string;
  className?: string;
  allowUrl?: (url: URL) => boolean;
  trustedPdf?: { blob: Blob; verified: true };
  download?: boolean;
  renderPreview?: (preview: { kind: Kind; name: string; content: ReactNode }) => ReactNode;
  renderFallback?: (fallback: { name: string; reason: Reason }) => ReactNode;
};

export type Approved = { kind: Kind; resource: Blob | string };

const formats = new Map<string, Kind>([
  ["image/png", "image"], ["image/jpeg", "image"], ["image/gif", "image"], ["image/webp", "image"],
  ["audio/mpeg", "audio"], ["audio/wav", "audio"],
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

export function resolve(props: FilePreviewProps): Approved | { reason: Reason } {
  validate(props);
  const { source, trustedPdf, allowUrl } = props;
  const blocked = { reason: "blocked" } as const;
  try {
    if (!source || typeof source !== "object") return blocked;
    const local = source instanceof Blob;
    // An own property on a File must not mask the browser's Blob type.
    const type: unknown = local ? Reflect.get(Blob.prototype, "type", source) : source.type;
    if (typeof type !== "string") return blocked;
    const kind = formats.get(type.toLowerCase());
    if (!kind) return { reason: "unsupported" };
    if (kind === "pdf" && (!local || trustedPdf?.verified !== true || trustedPdf.blob !== source)) {
      return blocked;
    }
    if (local) return { kind, resource: source };
    if (!allowUrl || typeof source.url !== "string") return blocked;
    const resource = approvedUrl(source.url, allowUrl);
    return resource ? { kind, resource } : blocked;
  } catch {
    return blocked;
  }
}
