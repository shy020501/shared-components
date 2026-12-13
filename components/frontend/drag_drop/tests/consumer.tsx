import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { DragDrop, type DragDropProps } from "@shared-components/drag-drop";
const original = Object.freeze([
  Object.freeze({ id: "a", items: Object.freeze(["a", "b"]) }),
  Object.freeze({ id: "empty", items: Object.freeze([]) }),
  Object.freeze({ id: "c", items: Object.freeze(["z"]) }),
]);
const events: unknown[] = [];
const config = { policy: "allow", reaction: "" };
const host = document.getElementById("root")!;
let container = host;
if (location.search === "?shadow") {
  const shadow = host.attachShadow({ mode: "open" });
  container = document.createElement("div");
  const style = document.createElement("style");
  const sheet = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"]')!.sheet!;
  style.textContent = Array.from(sheet.cssRules, rule => rule.cssText).join("\n");
  shadow.append(style, container);
}
const root = createRoot(container);
Object.assign(window, { events, config, original, unmount: () => root.unmount() });

function Harness() {
  const [groups, setGroups] = useState<DragDropProps["groups"]>(original);
  const [blocked, setBlocked] = useState(false);
  const [granted, setGranted] = useState(false);
  const [english, setEnglish] = useState(false);
  Object.assign(window, { setGroups, setEnglish });
  return <DragDrop groups={groups} className="custom"
    messages={english ? {
      button: "Move", handle: id => "Move " + id, instructions: "Press Space to move",
      empty: "Empty", end: "Last", outside: "Outside",
      start: s => "Started " + s.itemId,
      move: (m, ok) => (ok ? "Allowed " : "Blocked ") + m.to.groupId,
      drop: m => "Requested " + m.itemId, cancel: (s, reason) => s.itemId + " " + reason,
    } : undefined}
    renderHandle={({ itemId }) => <span>{english ? "Move " + itemId : itemId + " 이동"}</span>}
    renderItem={({ itemId, dragging }) => <article>{itemId}{dragging && " 활성"}</article>}
    renderOverlay={({ itemId }) => <strong>미리보기 {itemId}</strong>}
    onStart={s => events.push(["start", s])}
    onMove={s => {
      events.push(["move", s]);
      if (s.move.to.groupId !== "empty") return;
      if (s.allowed && config.reaction === "deny") config.policy = "deny";
      if (!s.allowed && ["grant", "revoke"].includes(config.reaction)) setGranted(true);
      if (s.allowed && ["state", "revoke"].includes(config.reaction)) setBlocked(true);
      if (s.allowed && config.reaction === "replace") setGroups([original[0]]);
      if (!s.allowed && config.reaction === "unmount") root.unmount();
    }}
    canMove={() => {
      if (config.policy === "throw") throw Error("private");
      if (config.policy === "invalid") return 1 as unknown as boolean;
      return !blocked && (granted || config.policy === "allow");
    }}
    onDrop={s => events.push(["drop", s])}
    onCancel={s => events.push(["cancel", s])} />;
}
root.render(<StrictMode>
  <Harness />
  {location.search === "?peers" && <>
    <input aria-label="search" />
    <DragDrop groups={[{ id: "peer", items: ["other"] }]}
      onStart={() => events.push(["peer-start"])}
      onDrop={() => events.push(["peer-drop"])}
      onCancel={() => events.push(["peer-cancel"])}
      renderItem={() => <ol id="nested"><li><span role="status">host</span></li></ol>} />
  </>}
</StrictMode>);
