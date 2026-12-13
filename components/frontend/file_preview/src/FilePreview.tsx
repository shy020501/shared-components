import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { resolve, type Approved, type FilePreviewProps } from "./source";
import { label, type Labels } from "./labels";
import "./preview.css";

function Fallback({ options, reason, pdfUnavailable }: {
  options: FilePreviewProps;
  reason: "blocked" | "unsupported" | "error";
  pdfUnavailable?: boolean;
}) {
  const { name, renderFallback, labels } = options;
  const message = label(labels, pdfUnavailable ? "pdfUnavailable" : reason);
  return (
    <div role={reason === "error" ? "alert" : "status"}>
      {renderFallback ? renderFallback({ name, reason }) : <p lang={message.lang}>{message.text}</p>}
    </div>
  );
}

function ImageView({ name, target, labels }: {
  name: string;
  target: RefObject<HTMLImageElement | null>;
  labels?: Labels;
}) {
  const [zoom, setZoom] = useState(100);
  const smaller = label(labels, "zoomOut");
  const larger = label(labels, "zoomIn");
  const scale = label(labels, "zoom");
  const scroll = label(labels, "scroll");
  return (
    <>
      <div className="sc-file-preview-tools">
        <button type="button" lang={smaller.lang} aria-disabled={zoom === 25}
          onClick={() => setZoom(value => Math.max(25, value - 25))}>{smaller.text}</button>
        <output lang={scale.lang} aria-label={scale.text}>{zoom}%</output>
        <button type="button" lang={larger.lang} aria-disabled={zoom === 400}
          onClick={() => setZoom(value => Math.min(400, value + 25))}>{larger.text}</button>
      </div>
      <div className="sc-file-preview-scroll" role="group" tabIndex={0} lang={scroll.lang}
        aria-label={name + " " + scroll.text}>
        <img ref={target} alt={name} style={{ width: zoom + "%" }} />
      </div>
    </>
  );
}

type Element = HTMLImageElement | HTMLMediaElement | HTMLIFrameElement;

type Region = RefObject<HTMLElement | null>;

function Download({ region, url, name, labels }: {
  region: Region;
  url: string;
  name: string;
  labels?: Labels;
}) {
  const link = useRef<HTMLAnchorElement>(null);
  useLayoutEffect(() => {
    const node = link.current;
    return () => {
      if (node && node.ownerDocument.activeElement === node) region.current?.focus();
    };
  }, [region]);
  const message = label(labels, "download");
  return <a ref={link} href={url} download={name} lang={message.lang}>{message.text}</a>;
}

function Asset({ kind, resource, options, fail, region, downloadOnly }: Approved & {
  options: Pick<FilePreviewProps, "name" | "download" | "labels">;
  downloadOnly?: boolean;
  fail: () => void;
  region: Region;
}) {
  const container = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [localUrl, setLocalUrl] = useState<string>();
  const [ready, setReady] = useState(false);
  const { name, labels, download } = options;

  useLayoutEffect(() => {
    const area = container.current;
    const player = video.current ?? audio.current;
    const node: Element | null = image.current ?? player ?? frame.current;
    const event = player ? "loadedmetadata" : "load";
    // An Activity can reconnect effects on the same DOM with preserved state.
    setReady(false);
    let active = true;
    const loaded = () => { if (active) setReady(true); };
    const failed = () => { if (active) fail(); };
    let owned: string | undefined;
    function release() {
      active = false;
      node?.removeEventListener(event, loaded);
      node?.removeEventListener("error", failed);
      try {
        player?.pause();
      } finally {
        try {
          node?.removeAttribute("src");
          player?.load();
        } finally {
          if (owned) URL.revokeObjectURL(owned);
        }
      }
    }

    try {
      let url: string;
      if (typeof resource === "string") {
        url = resource;
      } else {
        url = owned = URL.createObjectURL(resource);
        setLocalUrl(url);
      }
      node?.addEventListener(event, loaded);
      node?.addEventListener("error", failed);
      if (node) node.src = url;
    } catch {
      release();
      fail();
      return;
    }
    return () => {
      // Retain keyboard context when a focused control is about to disappear.
      if (area?.contains(area.ownerDocument.activeElement)) region.current?.focus();
      release();
    };
  }, [resource, fail, downloadOnly, region]);

  const status = label(labels, !ready ? "loading" : kind === "pdf" ? "pdfSent" : "ready");
  const help = label(labels, "pdfHelp");
  return (
    <div ref={container} className="sc-file-preview-asset">
      {!downloadOnly && <div role="status" lang={status.lang}>{status.text}</div>}
      {kind === "image" && <ImageView name={name} target={image} labels={labels} />}
      {kind === "audio" && <audio ref={audio} aria-label={name} controls controlsList="nodownload" preload="metadata" />}
      {kind === "video" && <video ref={video} aria-label={name} controls controlsList="nodownload" preload="metadata" />}
      {download && localUrl && <Download url={localUrl} name={name} labels={labels} region={region} />}
      {kind === "pdf" && !downloadOnly && <>
        <p lang={help.lang}>{help.text}</p>
        <iframe ref={frame} title={name} />
      </>}
    </div>
  );
}

function Session({ file, options, region }: { file: Approved; options: FilePreviewProps; region: Region }) {
  const [failed, setFailed] = useState(false);
  const fail = useCallback(() => setFailed(true), []);
  const { name, download, labels, renderPreview } = options;
  if (failed) return <Fallback options={options} reason="error" />;
  const asset = { ...file, region, options: { name, download, labels }, fail };
  if (file.kind === "pdf" && navigator.pdfViewerEnabled === false) {
    return <>
      <Fallback options={options} reason="unsupported" pdfUnavailable />
      {download && <Asset {...asset} downloadOnly />}
    </>;
  }
  const content = <Asset {...asset} />;
  return renderPreview ? renderPreview({ kind: file.kind, name, content }) : content;
}

export function FilePreview(options: FilePreviewProps) {
  const region = useRef<HTMLElement>(null);
  const file = resolve(options);
  const resource = "resource" in file ? file.resource : undefined;
  const kind = "kind" in file ? file.kind : undefined;
  // Key by Blob identity or normalized URL, never by a display name or signed URL text.
  const [current, setCurrent] = useState({ resource, kind, revision: 0 });
  if (current.resource !== resource || current.kind !== kind) {
    setCurrent({ resource, kind, revision: current.revision + 1 });
    return null;
  }
  const { name, className } = options;
  return (
    <section ref={region} className={["sc-file-preview", className].filter(Boolean).join(" ")}
      aria-label={name} tabIndex={-1}>
      {"reason" in file ? <Fallback options={options} reason={file.reason} /> :
        <Session region={region} key={current.revision} file={file} options={options} />}
    </section>
  );
}
