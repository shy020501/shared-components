import { useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ResizablePanel, type Sizes } from "@shared-components/resizable-panel";

const key = "studio.split.v1";
const start = { files: 30, preview: 70 };
const narrow = window.matchMedia("(max-width: 42rem)");

function subscribe(notify: () => void) {
  narrow.addEventListener("change", notify);
  return () => narrow.removeEventListener("change", notify);
}

function valid(value: Sizes) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === 2 && Number.isFinite(value.files) &&
    Number.isFinite(value.preview) && (value.files === 0 || value.files >= 20) &&
    value.files <= 60 && value.preview >= 40 && value.preview <= 100 &&
    Math.abs(value.files + value.preview - 100) <= 1e-8;
}

function restore() {
  const fallback = { current: start, open: start };
  try {
    const saved = localStorage.getItem(key);
    if (!saved) return fallback;
    const { current, open } = JSON.parse(saved);
    if (valid(current) && valid(open) && open.files > 0) return { current, open };
  } catch {
    // Storage can be disabled or contain a stale or damaged preference.
  }
  return fallback;
}

export function Split({ files, preview, onResizingChange }: {
  files: ReactNode;
  preview: ReactNode;
  onResizingChange: (active: boolean) => void;
}) {
  const pointer = useRef<number | null>(null);
  function finish(event: { pointerId: number }) {
    if (event.pointerId !== pointer.current) return;
    pointer.current = null;
    onResizingChange(false);
  }
  const vertical = useSyncExternalStore(subscribe, () => narrow.matches);
  const [{ current, open }, setLayout] = useState<{ current: Sizes; open: Sizes }>(restore);
  const [failed, setFailed] = useState(false);
  function change(next: Sizes) {
    const layout = { current: next, open: next.files ? next : open };
    setLayout(layout);
    try {
      localStorage.setItem(key, JSON.stringify(layout));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  return <section className="split" aria-label="자료 탐색"
    onPointerDownCapture={({ target, pointerId, isPrimary, button }) => {
      // Another device can have implicit capture without owning the active resize.
      if (pointer.current !== null || !isPrimary || button !== 0) return;
      if (target instanceof Element && target.getAttribute("role") === "separator" &&
          target.hasPointerCapture(pointerId)) {
        pointer.current = pointerId;
        onResizingChange(true);
      }
    }}
    onLostPointerCapture={finish} onPointerUpCapture={finish} onPointerCancelCapture={finish}>
    <div className="tools">
      <button className="action" onClick={() => change(open)}>저장한 비율로 펼치기</button>
      <span>파일 {Math.round(current.files)}% · 미리보기 {Math.round(current.preview)}%</span>
    </div>
    {failed && <p role="alert">비율을 이 화면에서만 유지합니다.</p>}
    <ResizablePanel orientation={vertical ? "vertical" : "horizontal"}
      panels={[
        { id: "files", label: "파일", content: files, min: 20, max: 60, collapsible: true },
        { id: "preview", label: "미리보기", content: preview, min: 40 },
      ]}
      sizes={current} onSizesChange={change} />
  </section>;
}
