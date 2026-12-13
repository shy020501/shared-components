import { useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { DragDrop, type DragDropProps, type Move } from "@shared-components/drag-drop";

const initial = [
  { id: "대기", items: ["메뉴", "검색"] },
  { id: "진행", items: [] },
  { id: "완료", items: ["로그인"] },
];
const allowed = ({ from, to }: Move) => from.groupId !== "완료" && to.groupId !== "완료";

export function Board() {
  const [groups, setGroups] = useState(initial);
  const onDrop: DragDropProps["onDrop"] = move => setGroups(current => {
    const { itemId, from, to } = move;
    const next = current.map(g => ({ ...g, items: [...g.items] }));
    const source = next.find(g => g.id === from.groupId);
    const target = next.find(g => g.id === to.groupId);
    if (!source || !target || source.items[from.index] !== itemId || !allowed(move)) return current;
    source.items.splice(from.index, 1);
    if (to.index > target.items.length) return current;
    target.items.splice(to.index, 0, itemId);
    return next;
  });
  return <DragDrop groups={groups} className="tasks" canMove={allowed} onDrop={onDrop}
    renderItem={({ itemId, position, dragging }) =>
      <article><strong>{itemId}</strong><br />{dragging ? "이동 중" : position.groupId}</article>}
    renderHandle={({ itemId }) => <span>⠿ {itemId} 이동</span>}
    renderOverlay={({ itemId }) => <strong>카드 · {itemId}</strong>} />;
}

export async function verify() {
  const root = createRoot(document.getElementById("root")!);
  flushSync(() => root.render(<Board />));
  if (document.querySelectorAll("article").length !== 3 ||
      !document.querySelector("button span")) throw Error("Board render failed");
}
