import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { resolve, type Approved, type FilePreviewProps } from "./source";
import "./preview.css";

const messages = {
  blocked: "미리보기가 허용되지 않았습니다.",
  unsupported: "이 형식의 미리보기를 지원하지 않습니다.",
  error: "파일을 불러오지 못했습니다.",
};

function Fallback({ options, reason }: {
  options: FilePreviewProps;
  reason: keyof typeof messages;
}) {
  const { name, renderFallback } = options;
  return (
    <div role={reason === "error" ? "alert" : "status"}>
      {renderFallback ? renderFallback({ name, reason }) :
        <p>{messages[reason]} 파일을 다시 선택하세요.</p>}
    </div>
  );
}

function ImageView({ name, target }: { name: string; target: RefObject<HTMLImageElement | null> }) {
  const [zoom, setZoom] = useState(100);
  return (
    <>
      <div className="sc-file-preview-tools">
        <button type="button" aria-disabled={zoom === 25}
          onClick={() => setZoom(value => Math.max(25, value - 25))}>축소</button>
        <output aria-label="배율">{zoom}%</output>
        <button type="button" aria-disabled={zoom === 400}
          onClick={() => setZoom(value => Math.min(400, value + 25))}>확대</button>
      </div>
      <div className="sc-file-preview-scroll" role="group" tabIndex={0} aria-label={name + " 스크롤"}>
        <img ref={target} alt={name} style={{ width: zoom + "%" }} />
      </div>
    </>
  );
}

type Element = HTMLImageElement | HTMLMediaElement | HTMLIFrameElement;

type Region = RefObject<HTMLElement | null>;

function Asset({ kind, resource, name, download, fail, region }: Approved & {
  name: string;
  download?: boolean;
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
  const viewerUnavailable = kind === "pdf" && navigator.pdfViewerEnabled === false;

  useLayoutEffect(() => {
    const area = container.current;
    const player = video.current ?? audio.current;
    const node: Element | null = image.current ?? player ?? frame.current;
    const event = player ? "loadedmetadata" : "load";
    const loaded = () => setReady(true);
    let owned: string | undefined;
    function release() {
      node?.removeEventListener(event, loaded);
      node?.removeEventListener("error", fail);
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
      node?.addEventListener("error", fail);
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
  }, [resource, fail, viewerUnavailable, region]);

  return (
    <div ref={container} className="sc-file-preview-asset">
      <div role="status">
        {viewerUnavailable ? "이 브라우저에서 PDF를 표시할 수 없습니다." :
          !ready ? "불러오는 중…" : kind === "pdf" ? "PDF 뷰어에 전달했습니다." : "미리보기 준비 완료"}
      </div>
      {kind === "image" && <ImageView name={name} target={image} />}
      {kind === "audio" && <audio ref={audio} aria-label={name} controls controlsList="nodownload" preload="metadata" />}
      {kind === "video" && <video ref={video} aria-label={name} controls controlsList="nodownload" preload="metadata" />}
      {download && localUrl && <a href={localUrl} download={name}>다운로드</a>}
      {kind === "pdf" && <>
        <p>문서가 보이지 않으면 원본을 PDF 리더에서 열거나 다른 파일을 선택하세요.</p>
        {!viewerUnavailable && <iframe ref={frame} title={name} />}
      </>}
    </div>
  );
}

function Session({ file, options, region }: { file: Approved; options: FilePreviewProps; region: Region }) {
  const [failed, setFailed] = useState(false);
  const fail = useCallback(() => setFailed(true), []);
  const { name, download, renderPreview } = options;
  if (failed) return <Fallback options={options} reason="error" />;
  const content = <Asset {...file} region={region} name={name} download={download} fail={fail} />;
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
