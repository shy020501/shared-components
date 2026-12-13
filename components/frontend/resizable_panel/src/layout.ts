import type { ReactNode } from "react";

export type Sizes = Readonly<Record<string, number>>;

type Orientation = "horizontal" | "vertical";
type Pane = {
  id: string;
  label: string;
  content: ReactNode;
  min?: number;
  max?: number;
  collapsible?: boolean;
};

export type ResizablePanelProps = {
  panels: readonly Pane[];
  orientation?: Orientation;
  initialSizes?: Sizes;
  sizes?: Sizes;
  onSizesChange?: (next: Sizes) => void;
  renderHandle?: (state: {
    beforeId: string;
    afterId: string;
    orientation: Orientation;
    sizes: Sizes;
  }) => ReactNode;
  className?: string;
};

const tolerance = 1e-8;
const named = (s: string) => typeof s === "string" && s.trim().length > 0;
const percent = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100;

export function validate({
  panels, orientation = "horizontal", className, onSizesChange, renderHandle,
}: ResizablePanelProps) {
  if (!Array.isArray(panels) || panels.length < 2 ||
      (orientation !== "horizontal" && orientation !== "vertical") ||
      (className !== undefined && typeof className !== "string") ||
      (onSizesChange !== undefined && typeof onSizesChange !== "function") ||
      (renderHandle !== undefined && typeof renderHandle !== "function")) {
    throw new TypeError("Invalid ResizablePanel configuration");
  }
  const ids = new Set<string>();
  let lower = 0;
  let upper = 0;
  for (const pane of panels) {
    if (!pane || !named(pane.id) || ids.has(pane.id) || !named(pane.label) ||
        !Object.hasOwn(pane, "content") ||
        (pane.collapsible !== undefined && typeof pane.collapsible !== "boolean")) {
      throw new TypeError("Invalid or duplicate panel");
    }
    ids.add(pane.id);
    const { min = 0, max = 100 } = pane;
    if (!percent(min) || !percent(max) || min > max) {
      throw new RangeError("Invalid panel limits");
    }
    lower += min;
    upper += max;
  }
  if (lower > 100 + tolerance || upper < 100 - tolerance) {
    throw new RangeError("Infeasible panel limits");
  }
  return Array.from(ids).sort();
}

export function fits(panels: readonly Pane[], sizes: Sizes) {
  if (!sizes || typeof sizes !== "object" || Array.isArray(sizes) ||
      Reflect.ownKeys(sizes).length !== panels.length) return false;
  let sum = 0;
  for (const { id, min = 0, max = 100, collapsible } of panels) {
    if (!Object.hasOwn(sizes, id)) return false;
    const n = sizes[id];
    if (!percent(n) || n > max || (n < min && !(collapsible && n === 0))) return false;
    sum += n;
  }
  return Math.abs(sum - 100) <= tolerance;
}

export function restore(panels: readonly Pane[], sizes: Sizes): Sizes {
  if (!fits(panels, sizes)) throw new RangeError("Invalid panel sizes");
  return Object.freeze(Object.fromEntries(panels.map(({ id }) => [id, sizes[id]])));
}

export function same(a: Sizes, b: Sizes) {
  return Object.keys(a).every(id => a[id] === b[id]);
}

// Share the difference equally. Each additional pass exhausts at least one bound.
function distribute(panels: readonly Pane[], values: number[], fixed: boolean[]): Sizes {
  for (let pass = 0; pass < panels.length; pass++) {
    const delta = 100 - values.reduce((sum, n) => sum + n, 0);
    if (Math.abs(delta) <= tolerance) break;
    const active = panels.map(({ min = 0, max = 100 }, i) =>
      !fixed[i] && (delta > 0 ? values[i] < max : values[i] > min));
    const count = active.filter(Boolean).length;
    if (!count) break;
    panels.forEach(({ min = 0, max = 100 }, i) => {
      if (active[i]) {
        const adjusted = Number((values[i] + delta / count).toFixed(12));
        values[i] = Math.max(min, Math.min(max, adjusted));
      }
    });
  }
  return Object.freeze(Object.fromEntries(panels.map(({ id }, i) => [id, values[i]])));
}

export function equalSizes(panels: readonly Pane[]): Sizes {
  const share = 100 / panels.length;
  return distribute(panels, panels.map(({ min = 0, max = 100 }) =>
    Math.max(min, Math.min(max, share))), []);
}

export function collapse(panels: readonly Pane[], sizes: Sizes, target: string) {
  return distribute(panels, panels.map(({ id }) => id === target ? 0 : sizes[id]),
    panels.map(({ id, collapsible }) => id === target || (!!collapsible && sizes[id] === 0)));
}

// The engine rounds percentages to thousandths. Preserve exact consumer bounds
// and absorb any rounding remainder without reopening collapsed panes.
export function fromEngine(panels: readonly Pane[], values: number[]) {
  const fixed = panels.map(({ collapsible }, i) => !!collapsible && values[i] === 0);
  return distribute(panels, panels.map(({ min = 0, max = 100 }, i) =>
    fixed[i] ? 0 : Math.max(min, Math.min(max, values[i]))), fixed);
}
