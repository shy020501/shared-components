import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { DragDrop, type DragDropProps } from "@shared-components/drag-drop";
const original = Object.freeze([
  Object.freeze({ id: "a", items: Object.freeze(["a", "b"]) }),
  Object.freeze({ id: "empty", items: Object.freeze([]) }),
  Object.freeze({ id: "c", items: Object.freeze(["z"]) }),
]);
const events: unknown[] = [];
const config = { policy: "allow" };
const host = document.getElementById("root")!;
const root = createRoot(host);
Object.assign(window, { events, config, original, unmount: () => root.unmount() });

function Harness() {
  const [groups, setGroups] = useState<DragDropProps["groups"]>(original);
  Object.assign(window, { setGroups });
  return <DragDrop groups={groups} className="custom"
    renderHandle={({ itemId }) => <span>{itemId} 이동</span>}
    renderItem={({ itemId, dragging }) => <article>{itemId}{dragging && " 활성"}</article>}
    renderOverlay={({ itemId }) => <strong>미리보기 {itemId}</strong>}
    onStart={s => events.push(["start", s])}
    onMove={s => events.push(["move", s])}
    canMove={() => {
      if (config.policy === "throw") throw Error("private");
      if (config.policy === "invalid") return 1 as unknown as boolean;
      return config.policy === "allow";
    }}
    onDrop={s => events.push(["drop", s])}
    onCancel={s => events.push(["cancel", s])} />;
}
root.render(<StrictMode><Harness /></StrictMode>);
