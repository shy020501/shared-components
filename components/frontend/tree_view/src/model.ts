import type { ReactNode } from "react";

export interface TreeViewProps<T> {
  label: string;
  nodes: readonly T[];
  getId(node: T): string;
  getLabel(node: T): string;
  getChildren(node: T): readonly T[];
  expanded: readonly string[];
  selected: readonly string[];
  onExpandedChange(next: string[]): void;
  onSelectionChange(next: string[]): void;
  multiple?: boolean;
  expandOnClick?: boolean;
  isDisabled?(node: T): boolean;
  query?: string;
  filter?(node: T, query: string): boolean;
  className?: string;
  messages?: { empty?: string; noResults?: string; invalid?: string };
  renderNode?(state: {
    node: T;
    level: number;
    expanded: boolean;
    selected: boolean;
    disabled: boolean;
  }): ReactNode;
}

function nonBlank(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function idList(ids: readonly string[]) {
  return Array.isArray(ids) && new Set(ids).size === ids.length && [...ids].every(nonBlank);
}

function validate<T>(p: TreeViewProps<T>) {
  const m = p.messages;
  if (m !== undefined && (!m || typeof m !== "object" || Array.isArray(m) ||
      [m.empty, m.noResults, m.invalid].some(value => value !== undefined && !nonBlank(value)))) {
    throw new TypeError("TreeView messages must be non-blank strings");
  }
  if (!nonBlank(p.label) || !idList(p.expanded) || !idList(p.selected) ||
      (p.multiple !== undefined && typeof p.multiple !== "boolean") ||
      (p.expandOnClick !== undefined && typeof p.expandOnClick !== "boolean") ||
      (!p.multiple && p.selected.length > 1) ||
      (p.query !== undefined && typeof p.query !== "string") ||
      (p.className !== undefined && typeof p.className !== "string") ||
      [p.getId, p.getLabel, p.getChildren, p.onExpandedChange, p.onSelectionChange]
        .some(fn => typeof fn !== "function") ||
      [p.filter, p.isDisabled, p.renderNode].some(fn => fn !== undefined && typeof fn !== "function")) {
    throw new TypeError("TreeView requires a label, valid ID lists, extractors and change handlers");
  }
}

export interface Row<T> {
  id: string;
  node: T;
  label: string;
  level: number;
  parent: Row<T> | undefined;
  children: Row<T>[];
  included: boolean;
  branch: boolean;
  expanded: boolean;
  selected: boolean;
  disabled: boolean;
}

function extract<T>(p: TreeViewProps<T>) {
  const query = p.query ?? "";
  const term = query.toLowerCase();
  const parents = new Map<string, string | undefined>();
  const selected = new Set(p.selected);
  const expanded = new Set(p.expanded);
  const rows: Row<T>[] = [];
  const stack: { nodes: readonly T[]; index: number; parent?: Row<T> }[] = [
    { nodes: p.nodes, index: 0 },
  ];

  // Visit even closed or filtered branches. Re-entering a cycle repeats a stable ID.
  while (stack.length) {
    const frame = stack[stack.length - 1];
    const { nodes, parent, index } = frame;
    if (!Array.isArray(nodes)) throw new TypeError();
    if (index === nodes.length) {
      stack.pop();
      continue;
    }
    if (!Object.hasOwn(nodes, index)) throw new TypeError();
    frame.index++;
    const node: T = nodes[index];
    const id = p.getId(node);
    if (!nonBlank(id) || parents.has(id)) throw new TypeError();
    parents.set(id, parent?.id);
    const label = p.getLabel(node);
    if (!nonBlank(label)) throw new TypeError();
    const disabled = p.isDisabled ? p.isDisabled(node) : false;
    const included = !query || (p.filter ? p.filter(node, query) : label.toLowerCase().includes(term));
    if (typeof disabled !== "boolean" || typeof included !== "boolean") throw new TypeError();
    const row: Row<T> = {
      node, id, parent, label, disabled, included, children: [],
      level: (parent?.level ?? 0) + 1,
      branch: false, expanded: false, selected: selected.has(id),
    };
    rows.push(row);
    stack.push({ nodes: p.getChildren(node), index: 0, parent: row });
  }

  // Propagate matches to ancestors once, then link siblings in input order.
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (row.parent && row.included) {
      row.parent.included = true;
      row.parent.branch = true;
      row.parent.expanded = !!query || expanded.has(row.parent.id);
    }
  }
  const visible = new Map<string, Row<T>>();
  const roots: Row<T>[] = [];
  for (const row of rows) {
    if (!row.included) continue;
    const parent = row.parent;
    if (parent) {
      if (!parent.expanded || !visible.has(parent.id)) continue;
      parent.children.push(row);
    } else {
      roots.push(row);
    }
    visible.set(row.id, row);
  }
  return { visible, roots, parents, invalid: false };
}

export function readTree<T>(props: TreeViewProps<T>) {
  validate(props);
  try {
    return extract(props);
  } catch {
    // Never render partially validated data or include the host error in the UI.
    return {
      visible: new Map<string, Row<T>>(), roots: [],
      parents: new Map<string, string | undefined>(), invalid: true,
    };
  }
}
