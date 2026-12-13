import type { ReactNode } from "react";

export interface Command {
  id: string;
  label: string;
  keywords?: readonly string[];
  group?: string;
  disabled?: boolean;
  revision?: string | number;
  run: (signal: AbortSignal) => void | Promise<void>;
}

export interface CommandPaletteProps {
  commands: readonly Command[];
  shortcut?: false | {
    key: string;
    ctrl?: boolean;
    meta?: boolean;
    alt?: boolean;
    shift?: boolean;
  };
  search?: (command: Command, query: string) => boolean;
  renderGroup?: (state: { group: string; count: number }) => ReactNode;
  renderCommand?: (state: {
    command: Command;
    active: boolean;
    disabled: boolean;
    pending: boolean;
  }) => ReactNode;
  className?: string;
}

function text(value: unknown) {
  return typeof value === "string" && value.trim().length > 0;
}

function flag(value: unknown) {
  return value === undefined || typeof value === "boolean";
}

export function validate(props: CommandPaletteProps) {
  const { commands, shortcut, className, search, renderGroup, renderCommand } = props;
  if (!Array.isArray(commands)) throw new TypeError("commands must be an array");
  const ids = new Set<string>();
  for (const item of commands) {
    if (!item || typeof item !== "object" || !text(item.id) || ids.has(item.id)) {
      throw new TypeError("Expected a unique, non-empty command id");
    }
    ids.add(item.id);
    const { label, keywords, group, disabled, revision, run } = item;
    if (!text(label) || !flag(disabled) || typeof run !== "function" ||
        (group !== undefined && !text(group)) ||
        (keywords !== undefined && (!Array.isArray(keywords) || !Array.from(keywords).every(text))) ||
        (revision !== undefined && !text(revision) && !Number.isFinite(revision))) {
      throw new TypeError("Invalid command properties");
    }
  }
  if (shortcut !== undefined && shortcut !== false) {
    if (!shortcut || typeof shortcut !== "object" || Array.isArray(shortcut) ||
        !(text(shortcut.key) || shortcut.key === " ") ||
        ![shortcut.ctrl, shortcut.meta, shortcut.alt, shortcut.shift].every(flag)) {
      throw new TypeError("Invalid shortcut");
    }
  }
  if ((className !== undefined && typeof className !== "string") ||
      [search, renderGroup, renderCommand].some(fn => fn !== undefined && typeof fn !== "function")) {
    throw new TypeError("Invalid palette options");
  }
}

function editing(target: EventTarget) {
  if (!(target instanceof Element)) return false;
  return target.matches(
    'input, textarea, select, [role="textbox"], [role="searchbox"], [role="combobox"], ' +
    '[contenteditable]:not([contenteditable="false"])',
  ) || (target instanceof HTMLElement && target.isContentEditable);
}

export function matches(event: KeyboardEvent, shortcut: Exclude<CommandPaletteProps["shortcut"], false>) {
  if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229 ||
      event.composedPath().some(editing)) return false;

  const key = event.key.toLowerCase();
  if (!shortcut) {
    return key === "k" && event.ctrlKey !== event.metaKey && !event.altKey && !event.shiftKey;
  }
  return key === shortcut.key.toLowerCase() &&
    event.ctrlKey === !!shortcut.ctrl && event.metaKey === !!shortcut.meta &&
    event.altKey === !!shortcut.alt && event.shiftKey === !!shortcut.shift;
}

export function results(commands: readonly Command[], query: string, search: CommandPaletteProps["search"]) {
  const needle = query.toLowerCase();
  const sections: { group?: string; items: Command[] }[] = [];
  const enabled: string[] = [];
  for (const command of commands) {
    if (query) {
      try {
        const match: unknown = search
          ? search(command, query)
          : [command.label, ...(command.keywords ?? [])].some(s => s.toLowerCase().includes(needle));
        if (typeof match !== "boolean") {
          if (match !== null && typeof match === "object") {
            // Observe native promises across realms without reading host then/catch.
            // Non-promises and broken species constructors can throw here.
            void Promise.prototype.then.call(match, () => {}, () => {});
          }
          return { sections: [], enabled: [], searchFailed: true };
        }
        if (!match) continue;
      } catch {
        return { sections: [], enabled: [], searchFailed: true };
      }
    }
    let section = sections.at(-1);
    if (!section || section.group !== command.group) {
      section = { group: command.group, items: [] };
      sections.push(section);
    }
    section.items.push(command);
    if (!command.disabled) enabled.push(command.id);
  }
  return { sections, enabled, searchFailed: false };
}
