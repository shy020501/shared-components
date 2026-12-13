import type { ReactNode } from "react";
import { checkMessages, type Messages } from "./messages";

export type Position = Readonly<{ groupId: string; index: number }>;
export type Start = Readonly<{ itemId: string; from: Position }>;
export type Move = Start & Readonly<{ to: Position }>;
export type Reason = "denied" | "outside" | "unchanged" | "changed" | "cancelled";
type Item = Readonly<{ itemId: string; position: Position }>;

export type DragDropProps = Readonly<{
  groups: readonly Readonly<{ id: string; items: readonly string[] }>[];
  onDrop: (move: Move) => void;
  canMove?: (move: Move) => boolean;
  onStart?: (start: Start) => void;
  onMove?: (candidate: { move: Move; allowed: boolean }) => void;
  onCancel?: (cancel: Start & { reason: Reason }) => void;
  renderItem?: (item: Item & { dragging: boolean }) => ReactNode;
  renderHandle?: (item: Item) => ReactNode;
  renderOverlay?: (start: Start) => ReactNode;
  messages?: Messages;
  className?: string;
}>;

export const groupKey = (id: string) => "group:" + id;
export const itemKey = (id: string) => "item:" + id;

export function validate(props: DragDropProps) {
  checkMessages(props.messages);
  if (!Array.isArray(props.groups) || typeof props.onDrop !== "function" ||
      (props.className !== undefined && typeof props.className !== "string")) {
    throw new TypeError("DragDrop requires groups, onDrop and an optional string className");
  }
  for (const fn of [props.canMove, props.onStart, props.onMove, props.onCancel,
    props.renderItem, props.renderHandle, props.renderOverlay]) {
    if (fn !== undefined && typeof fn !== "function") {
      throw new TypeError("DragDrop expects function callbacks and renderers");
    }
  }
  const ids = new Set<string>();
  function add(id: string, key: (id: string) => string) {
    if (typeof id !== "string" || !id.trim() || ids.has(key(id))) {
      throw new TypeError("DragDrop requires unique, non-empty group and item IDs");
    }
    ids.add(key(id));
  }
  const order = [];
  for (const group of props.groups) {
    if (!group || !Array.isArray(group.items)) throw new TypeError("DragDrop expects item arrays");
    add(group.id, groupKey);
    for (const id of group.items) add(id, itemKey);
    order.push([group.id, [...group.items]]);
  }
  return JSON.stringify(order);
}

export function same(a: Position, b: Position) {
  return a.groupId === b.groupId && a.index === b.index;
}

export function permits(props: DragDropProps, move: Move) {
  try {
    return props.canMove === undefined || props.canMove(move) === true;
  } catch {
    return false;
  }
}

// A row denotes its final index. The group itself denotes its trailing slot,
// including index zero for an empty group.
export function destination(groups: DragDropProps["groups"], key: unknown, from?: Position) {
  for (const { id, items } of groups) {
    if (from && key === groupKey(id)) {
      return { groupId: id, index: items.length - Number(from.groupId === id) };
    }
    const index = items.findIndex(item => itemKey(item) === key);
    if (index >= 0) return { groupId: id, index };
  }
  return null;
}

export function adjacent(groups: DragDropProps["groups"], from: Position, at: Position, code: string) {
  const column = groups.findIndex(group => group.id === at.groupId);
  const group = groups[column + Number(code === "ArrowRight") - Number(code === "ArrowLeft")];
  if (!group) return;
  const last = group.items.length - Number(group.id === from.groupId);
  const next = at.index + Number(code === "ArrowDown") - Number(code === "ArrowUp");
  const index = Math.max(0, Math.min(last, next));
  return index === group.items.length ? groupKey(group.id) : itemKey(group.items[index]);
}
