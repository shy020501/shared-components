import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { FilePreview, type FilePreviewProps } from "@shared-components/file-preview";

export function Gallery({ options, custom }: { options: FilePreviewProps; custom: boolean }) {
  if (!custom) return <FilePreview {...options} />;
  return (
    <FilePreview {...options} className="gallery"
      renderPreview={({ name, kind, content }) => (
        <figure style={{ margin: 0, display: "grid", gap: "1rem",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 18rem), 1fr))" }}>
          {content}
          <figcaption>{name} ({kind})</figcaption>
        </figure>
      )}
      renderFallback={({ name, reason }) => (
        <p><strong>{name}</strong> · {{
          blocked: "접근 제한", unsupported: "지원하지 않는 형식", error: "읽기 실패",
        }[reason]} · 다시 선택하세요.</p>
      )}
    />
  );
}

export async function verify() {
  const host = document.getElementById("root")!;
  const root = createRoot(host);
  const canvas = document.createElement("canvas");
  const brush = canvas.getContext("2d")!;
  brush.fillStyle = "#3c6773";
  brush.fillRect(0, 0, 300, 150);
  brush.fillStyle = "#fff6dc";
  brush.beginPath();
  brush.arc(200, 60, 30, 0, 2 * Math.PI);
  brush.fill();
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(value => value ? resolve(value) : reject(Error("PNG"))));
  const file = new File([blob], "달.png", { type: blob.type });
  for (const custom of [false, true]) {
    const options = {
      source: custom ? blob : file, name: file.name, download: custom,
      labels: custom ? { zoomIn: "크게 보기", zoom: "이미지 배율" } : undefined,
    };
    flushSync(() => root.render(<Gallery custom={custom} options={options} />));
    const image = host.querySelector("img")!;
    await image.decode();
    const [out, zoom] = host.querySelectorAll("button");
    if (zoom.textContent !== (custom ? "크게 보기" : "확대") || out.lang !== "ko" ||
        host.querySelector("output")?.getAttribute("aria-label") !== (custom ? "이미지 배율" : "배율")) {
      throw Error("Preview labels");
    }
    flushSync(() => zoom.click());
    if (image.naturalWidth !== 300 || image.style.width !== "125%" ||
        Boolean(host.querySelector("a[download]")) !== custom ||
        Boolean(host.querySelector(".gallery figcaption")) !== custom) throw Error("Preview");
    flushSync(() => out.click());
    if (host.querySelector("output")?.textContent !== "100%") throw Error("Zoom");
  }
}
