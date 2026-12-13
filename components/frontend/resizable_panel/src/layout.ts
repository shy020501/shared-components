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

// A collapsible pane contributes a point at zero and an open-state interval.
// Keep gaps: a simple min/max envelope can promise an impossible layout.
type Range = [number, number];

function rangeOf({ min = 0, max = 100, collapsible }: Pane): Range[] {
  return collapsible && min > 0 ? [[0, 0], [min, max]] : [[min, max]];
}

// sums[i] describes exactly what panes i..end can occupy together. Merge
// overlaps immediately instead of enumerating individual collapse histories.
function suffixSums(ranges: Range[][]) {
  const sums: Range[][] = [];
  sums[ranges.length] = [[0, 0]];
  const bounds: Range[] = [[0, 0]];
  ranges.forEach((options, i) => bounds.push([
    bounds[i][0] + options[0][0], bounds[i][1] + options[options.length - 1][1],
  ]));
  for (let i = ranges.length - 1; i > 0; i--) {
    const candidates: Range[] = [];
    const [min, max] = bounds[i];
    for (const [a, b] of ranges[i]) {
      for (const [c, d] of sums[i + 1]) {
        if (a + c > 100 - min + tolerance) break;
        if (b + d >= 100 - max - tolerance) candidates.push([a + c, b + d]);
      }
    }
    const merged: Range[] = [];
    for (const interval of candidates.sort((a, b) => a[0] - b[0])) {
      const previous = merged[merged.length - 1];
      if (previous && previous[1] >= interval[0]) previous[1] = Math.max(previous[1], interval[1]);
      else merged.push(interval);
    }
    sums[i] = merged;
  }
  return sums;
}

// Intersect the pane's own domain with the space left by its siblings.
function possible(options: Range[], total: number, rest: Range[]) {
  const result: Range[] = [];
  for (const [min, max] of options) {
    for (let i = rest.length - 1; i >= 0; i--) {
      const low = Math.max(min, total - rest[i][1]);
      const high = Math.min(max, total - rest[i][0]);
      if (low <= high + tolerance) {
        result.push([Math.min(low, max), Math.max(high, min)]);
      }
    }
  }
  return result;
}

function nearest(options: Range[], desired: number, start: number, key = false) {
  let best = start;
  let distance = Infinity;
  for (const [low, high] of options) {
    const candidate = Math.max(low, Math.min(high, desired));
    // A single arrow can cross a gap even if it exceeds the usual step.
    if (key && (candidate - start) * Math.sign(desired - start) < tolerance) continue;
    const difference = Math.abs(desired - candidate);
    if (difference < distance) {
      best = candidate;
      distance = difference;
    }
  }
  return best;
}

// Compute once per committed layout. A separator fixes the prefix, so find
// the target first and reserve a feasible remainder at every following pane.
export function prepareBoundaries(panels: readonly Pane[], sizes: Sizes) {
  const ranges = panels.map(rangeOf);
  const initial = panels.map(({ id }) => sizes[id]);
  const totals: number[] = [];
  totals[panels.length] = 0;
  for (let i = panels.length - 1; i >= 0; i--) totals[i] = totals[i + 1] + initial[i];
  const sums = suffixSums(ranges);
  const targets = ranges.map((options, i) => possible(options, totals[i], sums[i + 1]));

  function move(index: number, delta: number, key: boolean): Sizes {
    const start = initial[index];
    const target = nearest(targets[index], start + delta, start, key);
    if (Math.abs(target - start) < tolerance) return sizes;
    const next = { ...sizes, [panels[index].id]: target };
    let remaining = totals[index] - target;
    for (let i = index + 1; i < panels.length; i++) {
      const options = possible(ranges[i], remaining, sums[i + 1]);
      const wanted = remaining - totals[i + 1];
      // Prefer taking just the requested share. Skip an optional transition
      // if it would force the remaining siblings to move in reverse.
      const local = options.filter(([lo, hi]) =>
        lo <= Math.max(initial[i], wanted) + tolerance && hi >= Math.min(initial[i], wanted) - tolerance);
      const size = nearest(local.length ? local : options, wanted, initial[i]);
      next[panels[i].id] = size;
      remaining -= size;
    }
    return fits(panels, next) ? Object.freeze(next) : sizes;
  }
  return move;
}
