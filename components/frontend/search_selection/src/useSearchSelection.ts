import {
  useId, useLayoutEffect, useRef, useState,
  type ComponentPropsWithRef,
} from "react";

type Search<T> = (query: string, signal: AbortSignal) => Promise<readonly T[]>;

export type SearchSelectionConfig<T> = {
  getId: (item: T) => string;
  getLabel: (item: T) => string;
  getRemoveLabel?: (item: T) => string;
  value: readonly T[];
  onChange: (next: T[]) => void;
  multiple?: boolean;
  filter?: (item: T, query: string) => boolean;
  isDisabled?: (item: T) => boolean;
} & (
  | { items: readonly T[]; search?: never }
  | { search: Search<T>; items?: never }
);

export interface SearchSelectionState<T> {
  query: string;
  showStatus: boolean;
  status: "loading" | "ready" | "empty" | "error";
  options: readonly T[];
  activeId: string | null;
  inputProps: ComponentPropsWithRef<"input">;
  listProps: ComponentPropsWithRef<"ul">;
  getOptionProps: (item: T) => ComponentPropsWithRef<"li">;
  getRemoveProps: (item: T) => ComponentPropsWithRef<"button">;
}

function requireText(text: string): string {
  if (typeof text !== "string" || !text.trim()) {
    throw new TypeError("Expected a non-empty ID or label");
  }
  return text;
}

function checkConfig<T>(config: SearchSelectionConfig<T>) {
  const { items, search, value, multiple, getId, getLabel, onChange, filter, isDisabled } = config;
  if (
    !(search === undefined ? Array.isArray(items) : typeof search === "function" && items === undefined) ||
    !Array.isArray(value) ||
    (multiple !== undefined && typeof multiple !== "boolean") ||
    [getId, getLabel, onChange].some(fn => typeof fn !== "function") ||
    [filter, isDisabled, config.getRemoveLabel].some(fn => fn !== undefined && typeof fn !== "function")
  ) throw new TypeError("Invalid search selection configuration");
  if (!multiple && value.length > 1) throw new RangeError("Expected at most one selection");
  const selected = new Map<string, string>();
  for (const item of value) {
    const id = requireText(getId(item));
    const label = requireText(getLabel(item));
    if (selected.has(id)) throw new TypeError("Duplicate selection ID");
    selected.set(id, config.getRemoveLabel ? requireText(config.getRemoveLabel(item)) : label + " 제거");
  }
  return selected;
}

type Response<T> = {
  search: Search<T>;
  query: string;
  items: readonly T[] | null;
};

function useResults<T>(search: Search<T> | undefined, query: string) {
  const [response, setResponse] = useState<Response<T> | null>(null);
  useLayoutEffect(() => {
    setResponse(null);
    if (!search) return;
    // Each effect owns its generation, even for a repeated query or StrictMode replay.
    const controller = new AbortController();
    const { signal } = controller;
    async function load(run: Search<T>) {
      try {
        const pending = run(query, signal);
        if (typeof pending?.then !== "function") throw new TypeError("Expected a promise");
        const items = await pending;
        if (!signal.aborted) setResponse({ search: run, query, items });
      } catch {
        if (!signal.aborted) setResponse({ search: run, query, items: null });
      }
    }
    void load(search);
    return () => controller.abort();
  }, [query, search]);
  return response && response.query === query && response.search === search ? response : null;
}

type Row<T> = { item: T; position: number; disabled: boolean; label: string };

function predicate(value: boolean) {
  if (typeof value !== "boolean") throw new TypeError("Expected a boolean");
  return value;
}

function candidates<T>(
  config: SearchSelectionConfig<T>, query: string, response: Response<T> | null,
): { status: SearchSelectionState<T>["status"]; rows: Map<string, Row<T>> } {
  const { getId, getLabel, filter, isDisabled, search } = config;
  const rows = new Map<string, Row<T>>();
  if (search && !response) return { status: "loading", rows };
  try {
    const source = search ? response?.items : config.items;
    if (!Array.isArray(source)) return { status: "error", rows };
    const seen = new Set<string>();
    const needle = query.toLowerCase();
    for (const item of source) {
      const id = requireText(getId(item));
      const label = requireText(getLabel(item));
      if (seen.has(id)) return { status: "error", rows: new Map() };
      seen.add(id);
      if (filter ? !predicate(filter(item, query)) : !search && !label.toLowerCase().includes(needle)) {
        continue;
      }
      const disabled = isDisabled ? predicate(isDisabled(item)) : false;
      rows.set(id, { item, position: rows.size, disabled, label });
    }
    return { status: rows.size ? "ready" : "empty", rows };
  } catch {
    return { status: "error", rows: new Map() };
  }
}

const nearest: ScrollIntoViewOptions = { block: "nearest", inline: "nearest", behavior: "instant" };

// First scroll the list itself so ancestors never chase a distant off-list row.
function revealOption(list: HTMLUListElement, id: string) {
  const option = list.ownerDocument.getElementById(id);
  if (!option || !list.contains(option)) return;
  const top = list.getBoundingClientRect().top + list.clientTop;
  const bottom = top + list.clientHeight;
  const bounds = option.getBoundingClientRect();
  if (bounds.top < top) list.scrollTop -= Math.ceil(top - bounds.top);
  else if (bounds.bottom > bottom) list.scrollTop += Math.ceil(bounds.bottom - bottom);

  // A visible row inside the list can still be clipped by a panel or the viewport.
  option.scrollIntoView?.(nearest);
}

export function useSearchSelection<T>(config: SearchSelectionConfig<T>): SearchSelectionState<T> {
  const selected = checkConfig(config);
  const { search, getId, value, onChange, multiple = false } = config;
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const list = useRef<HTMLUListElement>(null);
  const composing = useRef(false);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const [showStatus, setShowStatus] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const response = useResults(search, query);
  const { status, rows } = candidates(config, query, response);
  const expanded = showStatus && status === "ready";
  const active = cursor === null ? undefined : rows.get(cursor);
  const activeId = expanded && active && !active.disabled ? cursor : null;
  const optionId = (row: Row<T>) => listId + "-option-" + row.position;
  const descendant = active && activeId !== null ? optionId(active) : undefined;

  useLayoutEffect(() => {
    if (cursor !== activeId) setCursor(null);
    const field = input.current;
    if (!field?.matches(":focus")) return;
    if (list.current && descendant) revealOption(list.current, descendant);
    // A popup above the field can move it even before the first arrow key.
    // Keep the focused input visible if the two elements cannot fit together.
    field.scrollIntoView?.(nearest);
  }, [cursor, activeId, descendant, expanded, showStatus, value.length]);

  function close() {
    setShowStatus(false);
    setCursor(null);
  }

  function edit(text: string) {
    setDraft(null);
    setQuery(text);
    setCursor(null);
    setShowStatus(true);
  }

  function choose(id: string) {
    const row = rows.get(id);
    if (!input.current || !expanded || composing.current || !row || row.disabled) return;
    close();
    setQuery("");
    input.current.focus();
    if (!selected.has(id)) onChange(multiple ? [...value, row.item] : [row.item]);
  }

  return {
    query, status, showStatus, activeId,
    options: Array.from(rows.values(), row => row.item),
    inputProps: {
      ref: input,
      id: listId + "-input",
      role: "combobox",
      autoComplete: "off",
      "aria-autocomplete": "list",
      "aria-controls": listId,
      "aria-expanded": expanded,
      "aria-activedescendant": descendant,
      value: draft ?? query,
      onFocus: () => setShowStatus(true),
      onClick: () => setShowStatus(true),
      onBlur() {
        composing.current = false;
        setDraft(null);
        close();
      },
      onCompositionStart() {
        composing.current = true;
        close();
      },
      onCompositionEnd(event) {
        composing.current = false;
        if (event.currentTarget.matches(":focus")) edit(event.currentTarget.value);
      },
      onChange(event) {
        const text = event.currentTarget.value;
        if (composing.current) setDraft(text);
        else edit(text);
      },
      onKeyDown(event) {
        if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Escape" && showStatus) {
          event.preventDefault();
          close();
        } else if (event.key === "Enter" && showStatus) {
          // A pending or empty query must not submit the host form with a previous selection.
          event.preventDefault();
          if (activeId !== null) choose(activeId);
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
          event.preventDefault();
          setShowStatus(true);
          const ids = Array.from(rows.keys()).filter(id => !rows.get(id)!.disabled);
          if (!ids.length) return;
          const step = event.key === "ArrowDown" ? 1 : -1;
          const index = activeId !== null ? ids.indexOf(activeId) : step > 0 ? -1 : 0;
          setCursor(ids[(index + step + ids.length) % ids.length]);
        }
      },
    },
    listProps: {
      ref: list,
      id: listId,
      role: "listbox",
      hidden: !expanded,
      "aria-multiselectable": multiple,
      "aria-busy": status === "loading",
    },
    getOptionProps(item) {
      const id = getId(item);
      const row = rows.get(id);
      if (!row) throw new RangeError("Expected a current option");
      return {
        id: optionId(row),
        role: "option",
        "aria-label": row.label,
        "aria-selected": selected.has(id),
        "aria-disabled": row.disabled,
        onMouseDown: event => event.preventDefault(),
        onClick: () => choose(id),
      };
    },
    getRemoveProps(item) {
      const id = getId(item);
      const name = selected.get(id);
      if (!name) throw new RangeError("Expected a selected item");
      return {
        type: "button",
        "aria-label": name,
        onClick() {
          if (!input.current) return;
          input.current.focus();
          onChange(value.filter(entry => getId(entry) !== id));
        },
      };
    },
  };
}
