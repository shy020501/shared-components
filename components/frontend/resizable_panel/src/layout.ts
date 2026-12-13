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
const maxDiscontinuousPanes = 32;
function checkDiscontinuousCount(count: number) {
  if (count > maxDiscontinuousPanes) {
    throw new RangeError("At most 32 collapsible panels with min > 0 are supported per group");
  }
}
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
  let discontinuous = 0;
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
    if (pane.collapsible && min > 0) checkDiscontinuousCount(++discontinuous);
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

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));

// Each half stores at most 2^16 disjoint intervals. The two endpoints share
// a buffer for point-only tables. All prefixes together use <4 MiB (<2 MiB
// for points), independently of the number of handles in the layout.
type IntervalTable = { lows: Float64Array; highs: Float64Array };
const zero = Float64Array.of(0);
const emptyTable: IntervalTable = { lows: zero, highs: zero };

function append(table: IntervalTable, [min, max]: Range): IntervalTable {
  const n = table.lows.length;
  const lows = new Float64Array(n * 2);
  const highs = min === max && table.lows === table.highs ? lows : new Float64Array(n * 2);
  let closed = 0, open = 0, length = 0;
  while (closed < n || open < n) {
    let low: number, high: number;
    if (open === n || (closed < n && table.lows[closed] <= table.lows[open] + min)) {
      low = table.lows[closed];
      high = table.highs[closed++];
    } else {
      low = table.lows[open] + min;
      high = table.highs[open++] + max;
    }
    if (length && low <= highs[length - 1]) {
      highs[length - 1] = Math.max(highs[length - 1], high);
    } else {
      lows[length] = low;
      highs[length++] = high;
    }
  }
  const starts = lows.subarray(0, length);
  return { lows: starts, highs: highs === lows ? starts : highs.subarray(0, length) };
}

function intervalSums(options: readonly Range[]) {
  const split = Math.ceil(options.length / 2);
  const halves = [[emptyTable], [emptyTable]];
  function table(side: number, count: number) {
    const tables = halves[side];
    while (tables.length <= count) {
      const last = tables.length - 1;
      tables.push(append(tables[last], options[side * split + last]));
    }
    return tables[count];
  }
  return (count: number) => {
    const first = Math.min(count, split);
    const a = table(0, first), b = table(1, count - first);
    return a.lows.length < b.lows.length ? [a, b] as const : [b, a] as const;
  };
}

function lowerBound(sorted: Float64Array, target: number, addend: number) {
  let low = 0, high = sorted.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (addend + sorted[mid] < target) low = mid + 1;
    else high = mid;
  }
  return low;
}

// Find a pair sum inside [low, high], or the closest on either side.
// Walking opposite ends discards an entire row or column on each step.
// When one half is short, binary search avoids walking the longer table.
function adjacentSums(small: IntervalTable, large: IntervalTable, low: number, high: number): Range[] {
  let below = -Infinity, above = Infinity;
  if (small.lows.length * Math.log2(large.lows.length + 1) < large.lows.length) {
    for (let i = 0; i < small.lows.length; i++) {
      const j = lowerBound(large.highs, low, small.highs[i]);
      if (j < large.lows.length) {
        const start = small.lows[i] + large.lows[j];
        if (start <= high) return [[start, small.highs[i] + large.highs[j]]];
        above = Math.min(above, start);
      }
      if (j > 0) below = Math.max(below, small.highs[i] + large.highs[j - 1]);
    }
  } else {
    let i = Math.max(0, lowerBound(small.highs, low, large.highs.at(-1)!) - 1);
    let j = Math.min(large.lows.length - 1, lowerBound(large.lows, high, small.lows[0]));
    while (i < small.lows.length && j >= 0) {
      const end = small.highs[i] + large.highs[j];
      const start = small.lows[i] + large.lows[j];
      if (end < low) { below = Math.max(below, end); i++; }
      else if (start > high) { above = Math.min(above, start); j--; }
      else return [[start, end]];
    }
  }
  const result: Range[] = [];
  if (Number.isFinite(below)) result.push([below, below]);
  if (Number.isFinite(above)) result.push([above, above]);
  return result;
}

export function prepareConstraints(panels: readonly Pane[]) {
  const ranges = panels.map(rangeOf);
  const end = panels.length;
  const mandatory: Range[] = [];
  const optional: Range[] = []; // reverse panel order, shared by every separator
  const count: number[] = [];
  const openMin = [0], openMax = [0];
  count[end] = 0;
  mandatory[end] = [0, 0];
  for (let i = end - 1; i >= 0; i--) {
    const [low, high] = mandatory[i + 1];
    const [min, max] = ranges[i][0];
    mandatory[i] = [low + min, high + max];
    if (ranges[i].length === 2) {
      const opened = ranges[i][1];
      optional.push(opened);
      openMin.push(openMin.at(-1)! + opened[0]);
      openMax.push(openMax.at(-1)! + opened[1]);
    }
    count[i] = optional.length;
  }
  checkDiscontinuousCount(optional.length);
  let suffixTables: ReturnType<typeof intervalSums> | undefined;

  function closest(index: number, total: number, desired: number,
    floor = -Infinity, ceiling = Infinity): number | undefined {
    const [baseLow, baseHigh] = mandatory[index + 1];
    const n = count[index + 1];
    let best: number | undefined;
    let distance = Infinity;
    for (const [min, max] of ranges[index]) {
      if (max < floor || min > ceiling) continue;
      // Convert a sibling sum back to a size of the selected pane. The
      // tolerance only bridges arithmetic residue at a feasibility boundary.
      function candidate(low: number, high: number) {
        if (total - high > max + tolerance || total - low < min - tolerance) return;
        const value = clamp(clamp(desired, total - high, total - low), min, max);
        if (value >= floor && value <= ceiling) return value;
      }
      function record(value: number | undefined) {
        if (value === undefined) return;
        const d = Math.abs(desired - value);
        if (d < distance || (d === distance && value < best!)) {
          best = value;
          distance = d;
        }
      }

      record(candidate(baseLow, baseHigh));
      record(candidate(baseLow + openMin[n], baseHigh + openMax[n]));
      const bound = candidate(baseLow, baseHigh + openMax[n]);
      if (bound === undefined || best === bound) continue;
      suffixTables ??= intervalSums(optional);
      const [small, large] = suffixTables(n);
      const goal = total - clamp(desired, min, max);
      for (const [low, high] of adjacentSums(small, large, goal - baseHigh, goal - baseLow)) {
        record(candidate(baseLow + low, baseHigh + high));
      }
    }
    return best;
  }

  // React or an engine subscription may still reference an older render.
  // Drop its numeric buffers on commit; a later query can rebuild them.
  return { closest, release() { suffixTables = undefined; } };
}

export function prepareBoundaries(panels: readonly Pane[], sizes: Sizes, { closest } = prepareConstraints(panels)) {
  const initial = panels.map(({ id }) => sizes[id]);
  const end = panels.length;
  const totals: number[] = [];
  totals[end] = 0;
  for (let i = end - 1; i >= 0; i--) totals[i] = totals[i + 1] + initial[i];

  function target(index: number, delta: number, key: boolean) {
    const start = initial[index];
    return closest(index, totals[index], start + delta,
      key && delta > 0 ? start + tolerance : -Infinity,
      key && delta < 0 ? start - tolerance : Infinity) ?? start;
  }

  function move(index: number, delta: number, key: boolean): Sizes {
    const size = target(index, delta, key);
    if (Math.abs(size - initial[index]) < tolerance) return sizes;
    const next = { ...sizes, [panels[index].id]: size };
    let remaining = totals[index] - size;
    for (let i = index + 1; i < end; i++) {
      const wanted = remaining - totals[i + 1];
      // Prefer a sibling move in the requested direction, reserving a
      // reachable remainder even when a later pane must cross a collapse gap.
      const value = closest(i, remaining, wanted,
        Math.min(initial[i], wanted) - tolerance, Math.max(initial[i], wanted) + tolerance)
        ?? closest(i, remaining, wanted);
      if (value === undefined) return sizes;
      next[panels[i].id] = value;
      remaining -= value;
    }
    return fits(panels, next) ? Object.freeze(next) : sizes;
  }
  return { target, move };
}
