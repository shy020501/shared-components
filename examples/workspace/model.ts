import type { Move } from "@shared-components/drag-drop";

export const files = [
  { id: "cover", name: "표지.png" },
  { id: "sound", name: "시그널.wav" },
  { id: "memo", name: "초안.txt" },
];
export const folder = { id: "album", name: "여름 앨범" };
export const initial = "cover,sound,memo~";
const lanes = ["제작 중", "검토 중"];

export function groupsOf(order: string) {
  return order.split("~").map((part, i) => ({
    id: lanes[i], items: part ? part.split(",") : [],
  }));
}

// Only complete permutations of the public sample IDs may cross the URL boundary.
export function validOrder(order: string) {
  if (typeof order !== "string" || order.length > initial.length) return false;
  const groups = groupsOf(order);
  const all = groups.flatMap(group => group.items);
  return groups.length === 2 && all.length === files.length &&
    files.every(file => all.includes(file.id)) && !groups[1].items.includes("memo");
}

export function applyMove(order: string, { itemId, from, to }: Move) {
  const groups = groupsOf(order);
  const source = groups.find(group => group.id === from.groupId);
  const target = groups.find(group => group.id === to.groupId);
  if (!source || !target || !Number.isInteger(from.index) || source.items[from.index] !== itemId ||
      !Number.isInteger(to.index) || to.index < 0) return;
  source.items.splice(from.index, 1);
  if (to.index > target.items.length) return;
  target.items.splice(to.index, 0, itemId);
  const next = groups.map(group => group.items.join(",")).join("~");
  if (validOrder(next) && next !== order) return next;
}
