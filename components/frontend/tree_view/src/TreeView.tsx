import { Component, createRef, useId, type KeyboardEvent, type ReactNode } from "react";
import { readTree, type Row, type TreeViewProps } from "./model";
import "./tree.css";

export type { TreeViewProps } from "./model";

function toggle(ids: readonly string[], id: string) {
  return ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id];
}

export function TreeView<T>(props: TreeViewProps<T>) {
  const id = useId();
  const model = readTree(props);
  const {
    empty = "항목이 없습니다.",
    noResults = "검색 결과가 없습니다.",
    invalid = "트리 데이터를 확인하세요.",
  } = props.messages ?? {};
  const status = model.invalid || model.roots.length ? "" : props.query ? noResults : empty;
  return (
    <div className="sc-tree-container">
      <Tree options={props} model={model}
        description={model.invalid ? id + "-error" : status ? id : undefined} />
      <div role="status" id={id}>{status}</div>
      {model.invalid && <div role="alert" id={id + "-error"}>{invalid}</div>}
    </div>
  );
}

type View<T> = {
  options: TreeViewProps<T>;
  model: ReturnType<typeof readTree<T>>;
  description: string | undefined;
};

function activeElement(root: HTMLElement) {
  return (root.getRootNode() as Document | ShadowRoot).activeElement;
}

// A branch includes its whole subtree. Only the first row carries the focus ring.
function reveal(item: HTMLElement) {
  item.firstElementChild?.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "instant" });
}

// Test the painted row inside its own DOM root. Hit testing accounts for
// clipping by the page and nested scroll containers, including shadow hosts.
function rowInView(item: Element) {
  const row = item.firstElementChild;
  const scope = item.getRootNode() as Document | ShadowRoot;
  if (!row || !scope.elementFromPoint) return false;
  const { left, width, top, bottom } = row.getBoundingClientRect();
  const x = left + width / 2;
  return row.contains(scope.elementFromPoint(x, top + 1)) &&
    row.contains(scope.elementFromPoint(x, bottom - 1));
}

type FocusSnapshot = { inside: boolean; visible: boolean };

// Snapshot actual focus before React removes or reorders DOM nodes. A blur
// listener alone cannot distinguish removal from leaving the tree.
class Tree<T> extends Component<View<T>> {
  private root = createRef<HTMLDivElement>();
  private items = new Map<string, HTMLDivElement>();
  private entered = false;
  private cursor: string | undefined;

  private tabStop(id?: string) {
    const old = this.cursor === undefined ? this.root.current : this.items.get(this.cursor);
    if (old) old.tabIndex = -1;
    this.cursor = id;
    const next = id === undefined ? this.root.current! : this.items.get(id)!;
    next.tabIndex = 0;
    return next;
  }

  componentDidMount() {
    this.initialTabStop();
  }

  private initialTabStop() {
    const { visible, roots } = this.props.model;
    this.tabStop(Array.from(visible.values()).find(row => row.selected)?.id ?? roots[0]?.id);
  }

  getSnapshotBeforeUpdate(): FocusSnapshot {
    const root = this.root.current!;
    const active = activeElement(root);
    const inside = root.contains(active);
    return { inside, visible: inside && !!active && active !== root && rowInView(active) };
  }

  componentDidUpdate(previous: View<T>, _: unknown, before: FocusSnapshot) {
    if (!this.entered) {
      this.initialTabStop();
      return;
    }
    const { visible, roots, parents } = this.props.model;
    // For a deletion, find the first surviving ancestor. For a move, follow
    // the new path, even when the destination branch is closed.
    let id = this.cursor;
    while (id !== undefined && !parents.has(id)) id = previous.model.parents.get(id);
    while (id !== undefined && !visible.has(id)) id = parents.get(id);
    const target = this.tabStop(id ?? roots[0]?.id);
    if (!before.inside) return;
    const active = activeElement(target);
    if (active === target) {
      // Leave manual scrolling alone when a host refresh keeps the same focus.
      if (before.visible && !rowInView(target)) reveal(target);
    } else if (active === this.root.current || target.ownerDocument.activeElement === target.ownerDocument.body) {
      target.focus({ preventScroll: target !== this.root.current });
    }
  }

  private select(row: Row<T>) {
    const p = this.props.options;
    if (!row.disabled) {
      p.onSelectionChange(p.multiple ? toggle(p.selected, row.id) : [row.id]);
    }
  }

  private disclose(row: Row<T>) {
    const p = this.props.options;
    if (row.branch && !p.query && !row.disabled) p.onExpandedChange(toggle(p.expanded, row.id));
  }

  private keyDown(event: KeyboardEvent<HTMLDivElement>, row: Row<T>, order: Row<T>[], index: number) {
    if (event.target !== event.currentTarget || event.nativeEvent.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    let next: Row<T> | undefined;
    switch (event.key) {
      case "Home": next = order[0]; break;
      case "End": next = order[order.length - 1]; break;
      case "ArrowUp": next = order[index - 1]; break;
      case "ArrowDown": next = order[index + 1]; break;
      case "ArrowRight":
        if (row.expanded) next = row.children[0];
        else this.disclose(row);
        break;
      case "ArrowLeft":
        if (row.expanded && !this.props.options.query && !row.disabled) this.disclose(row);
        else next = row.parent;
        break;
      case "Enter":
      case " ":
        if (!event.repeat) this.select(row);
        break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (next === row) reveal(event.currentTarget);
    else if (next) this.items.get(next.id)?.focus({ preventScroll: true });
  }

  render() {
    const { options: p, model: { visible, roots }, description } = this.props;
    const order = Array.from(visible.values());
    const markup = new Map<string, ReactNode>();
    // Build nested ARIA groups bottom up without recursive data traversal.
    for (let index = order.length - 1; index >= 0; index--) {
      const row = order[index];
      const { id, node, level, expanded, selected, disabled, label, branch } = row;
      const content = p.renderNode ? p.renderNode({ node, level, expanded, selected, disabled }) : label;
      const locked = disabled || !!p.query;
      markup.set(id, (
        <div key={id} role="treeitem" aria-label={label} aria-level={level}
          aria-expanded={branch ? expanded : undefined} aria-selected={selected}
          aria-disabled={disabled} tabIndex={-1}
          ref={element => {
            if (element) this.items.set(id, element);
            else this.items.delete(id);
          }}
          onFocus={event => {
            if (event.target === event.currentTarget) reveal(this.tabStop(id));
          }}
          onClick={event => {
            event.stopPropagation();
            event.currentTarget.focus({ preventScroll: true });
            if (p.expandOnClick && branch && !p.query) this.disclose(row);
            else this.select(row);
          }}
          onKeyDown={event => this.keyDown(event, row, order, index)}
        >
          <div className="sc-tree-row"
            style={{ paddingInlineStart: `min(${level - 1} * var(--sc-tree-indent, 1.25rem), 40%)` }}
          >
            <span aria-hidden="true" className="sc-tree-marker"
              data-toggle={branch && !locked || undefined}
              onClick={branch ? event => {
                event.stopPropagation();
                this.items.get(id)?.focus({ preventScroll: true });
                this.disclose(row);
              } : undefined}
            >{branch && (expanded ? "▾" : "▸")}</span>
            <span className="sc-tree-content">{content}</span>
          </div>
          {expanded && <div role="group">{row.children.map(child => markup.get(child.id))}</div>}
        </div>
      ));
    }
    return (
      <div ref={this.root} role="tree" aria-label={p.label} tabIndex={-1}
        className={["sc-tree-view", p.className].filter(Boolean).join(" ")}
        aria-multiselectable={!!p.multiple} aria-describedby={description}
        onFocus={() => { this.entered = true; }}
      >
        {roots.map(row => markup.get(row.id))}
      </div>
    );
  }
}
