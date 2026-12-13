import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { DragDrop } from "@shared-components/drag-drop";

export function List() {
  const [items, setItems] = useState(["초안", "검토", "출시"]);
  return <DragDrop groups={[{ id: "할 일", items }]} onDrop={({ itemId, from, to }) => {
    setItems(current => {
      if (current[from.index] !== itemId) return current;
      const next = [...current];
      next.splice(from.index, 1);
      next.splice(to.index, 0, itemId);
      return next;
    });
  }} />;
}

export async function verify() {
  const root = createRoot(document.getElementById("root")!);
  flushSync(() => root.render(<List />));
  const first = document.querySelector("button")!;
  first.focus();
  const status = document.querySelector('[role="status"]')!;
  for (const [code, expected] of [["Space", "시작"], ["ArrowDown", "2번째"], ["Space", "요청"]]) {
    first.dispatchEvent(new KeyboardEvent("keydown", {
      bubbles: true, cancelable: true, code, key: code === "Space" ? " " : code,
    }));
    const deadline = performance.now() + 1500;
    while (!status.textContent?.includes(expected)) {
      if (performance.now() >= deadline) throw Error("Missing keyboard feedback");
      await new Promise(requestAnimationFrame);
    }
  }
  if (document.querySelectorAll("button")[1] !== first || first !== document.activeElement ||
      getComputedStyle(first).touchAction !== "none") throw Error("List reorder failed");
}
