import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { ResizablePanel, type Sizes } from "@shared-components/resizable-panel";
import "./extended.css";

const original = { outline: 25, page: 50, notes: 25 };

export function Extended({ onChange }: { onChange?: (next: Sizes) => void }) {
  const [sizes, setSizes] = useState<Sizes>(original);
  const [saved, save] = useState<Sizes>(original);
  const [session, restart] = useState(0);
  return (
    <article>
      <button onClick={() => restart(session + 1)}>다시 열기</button>
      <button onClick={() => setSizes(saved)}>저장한 비율</button>
      <ResizablePanel key={session} className="notes-split" orientation="vertical"
        panels={[
          { id: "outline", label: "개요", content: <h2>작업 기록</h2>, min: 10, max: 60, collapsible: true },
          { id: "page", label: "내용", content: <textarea aria-label="메모" />, min: 20 },
          { id: "notes", label: "참조", content: "참고 문서", min: 10 },
        ]}
        sizes={sizes}
        onSizesChange={next => {
          if (next.outline > 0) save(next);
          setSizes(next);
          onChange?.(next);
        }}
        renderHandle={({ beforeId, sizes }) =>
          <strong>{beforeId === "outline" ? "개요" : "내용"} {Math.round(sizes[beforeId])}%</strong>}
      />
    </article>
  );
}

export async function verify() {
  const root = createRoot(document.getElementById("root")!);
  const changes: number[] = [];
  flushSync(() => root.render(<Extended onChange={next => changes.push(next.outline)} />));
  function click(label: string) {
    const button = Array.from(document.querySelectorAll("button")).find(b => b.textContent === label);
    if (!button) throw Error("Missing control");
    flushSync(() => button.click());
  }
  click("개요 접기");
  click("다시 열기");
  click("저장한 비율");
  const handle = document.querySelector('[role="separator"]')!;
  if (changes.join() !== "0" || handle.textContent !== "개요 25%" ||
      handle.getAttribute("aria-valuenow") !== "25") throw Error("Controlled restore failed");
}
