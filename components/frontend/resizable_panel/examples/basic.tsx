import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { ResizablePanel, type ResizablePanelProps } from "@shared-components/resizable-panel";

export function Basic({ onSizesChange }: Pick<ResizablePanelProps, "onSizesChange">) {
  return <ResizablePanel panels={[
    { id: "list", label: "목록", content: <strong>문서 목록</strong>, min: 10, max: 70, collapsible: true },
    { id: "body", label: "본문", content: <p>선택한 문서</p>, min: 20 },
  ]} initialSizes={{ list: 30, body: 70 }} onSizesChange={onSizesChange} />;
}

export async function verify() {
  const root = createRoot(document.getElementById("root")!);
  const changes: number[] = [];
  flushSync(() => root.render(<Basic onSizesChange={next => changes.push(next.list)} />));
  const button = document.querySelector("button")!;
  const separator = document.querySelector('[role="separator"]')!;
  flushSync(() => button.click());
  flushSync(() => button.click());
  if (changes.join() !== "0,30" || separator.getAttribute("aria-valuenow") !== "30" ||
      !document.getElementById(separator.getAttribute("aria-controls")!)) {
    throw new Error("Panel restoration failed");
  }
}
