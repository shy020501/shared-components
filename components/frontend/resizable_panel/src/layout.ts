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

// Merge the closed and open copies in order. When the table would overflow,
// leave this pane for the exact search. No reachable interval is discarded.
const intervalBudget = 1024;
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));

function addOptional(rest: Range[], [min, max]: Range): Range[] | undefined {
  const merged: Range[] = [];
  let closed = 0, open = 0;
  while (closed < rest.length || open < rest.length) {
    let a: number, b: number;
    if (open === rest.length || (closed < rest.length && rest[closed][0] <= rest[open][0] + min)) {
      [a, b] = rest[closed++];
    } else {
      [a, b] = rest[open++];
      a += min;
      b += max;
    }
    const last = merged[merged.length - 1];
    if (last && last[1] >= a) last[1] = Math.max(last[1], b);
    else {
      if (merged.length === intervalBudget) return;
      merged.push([a, b]);
    }
  }
  return merged;
}

// Each half indexes at most 2^16 exact sums. All prefix tables in both
// halves together occupy less than 2 MiB, shared across a committed layout.
const halfLimit = 16;
const zero = Float64Array.of(0);

function append(sorted: Float64Array, weight: number) {
  const merged = new Float64Array(sorted.length * 2);
  let closed = 0, open = 0;
  for (let i = 0; i < merged.length; i++) {
    if (open === sorted.length || (closed < sorted.length && sorted[closed] <= sorted[open] + weight)) {
      merged[i] = sorted[closed++];
    } else {
      merged[i] = sorted[open++] + weight;
    }
  }
  return merged;
}

function fixedSums(weights: readonly number[]) {
  const split = Math.min(halfLimit, Math.ceil(weights.length / 2));
  const halves = [[zero], [zero]];
  function table(side: number, count: number) {
    const tables = halves[side];
    while (tables.length <= count) {
      const last = tables.length - 1;
      tables.push(append(tables[last], weights[side * split + last]));
    }
    return tables[count];
  }
  return {
    capacity: split + halfLimit,
    pair(count: number) {
      const first = Math.min(count, split);
      return [table(1, count - first), table(0, first)] as const;
    },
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
function adjacentSums(small: Float64Array, large: Float64Array, low: number, high: number) {
  let below = -Infinity, above = Infinity;
  if (small.length * Math.log2(large.length + 1) < large.length) {
    for (const x of small) {
      const j = lowerBound(large, low, x);
      if (j < large.length) {
        const sum = x + large[j];
        if (sum <= high) return [sum];
        above = Math.min(above, sum);
      }
      if (j > 0) below = Math.max(below, x + large[j - 1]);
    }
  } else {
    let i = Math.max(0, lowerBound(small, low, large.at(-1)!) - 1);
    let j = Math.min(large.length - 1, lowerBound(large, high, small[0]));
    while (i < small.length && j >= 0) {
      const sum = small[i] + large[j];
      if (sum < low) { below = Math.max(below, sum); i++; }
      else if (sum > high) { above = Math.min(above, sum); j--; }
      else return [sum];
    }
  }
  return [below, above].filter(Number.isFinite);
}

function partialSums(values: number[]) {
  const result = [0];
  for (const value of values) result.push(result.at(-1)! + value);
  return result;
}

export function prepareConstraints(panels: readonly Pane[]) {
  const ranges = panels.map(rangeOf);
  const end = panels.length;
  const mandatory: Range[] = [];
  const optional: Range[] = []; // reverse panel order, shared by every separator
  const weights: number[] = [];
  const bands: Range[] = [];
  const weightCounts = [0];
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
      if (opened[0] === opened[1]) weights.push(opened[0]);
      else bands.push(opened);
      weightCounts.push(weights.length);
      openMin.push(openMin.at(-1)! + opened[0]);
      openMax.push(openMax.at(-1)! + opened[1]);
    }
    count[i] = optional.length;
  }
  // Share one suffix index across handles. Shorter suffixes can use a
  // temporary index; they are never all retained by the committed layout.
  const points = fixedSums(weights);
  const empty = { count: 0, intervals: [[0, 0]] as Range[] };
  let cached = empty;
  let overflow = Infinity;
  function suffix(n: number) {
    let index = n >= cached.count ? cached : empty;
    while (index.count < Math.min(n, overflow)) {
      const intervals = addOptional(index.intervals, optional[index.count]);
      if (!intervals) { overflow = index.count; break; }
      index = { count: index.count + 1, intervals };
    }
    if (index.count > cached.count) cached = index;
    return index;
  }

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
      const indexed = suffix(n);
      const table = indexed.intervals;
      const weightCount = weightCounts[n];
      const pointCount = Math.min(weightCount, points.capacity);
      if (pointCount > indexed.count) {
        // Gaps between counts of open panes need no pair walk. Both extremes
        // for each count are attainable even when other sums lie in between.
        const options = optional.slice(0, n);
        const lows = partialSums(options.map(r => r[0]).sort((a, b) => a - b));
        const highs = partialSums(options.map(r => r[1]).sort((a, b) => b - a));
        for (let k = 0; k <= n; k++) {
          record(candidate(baseLow + lows[k], baseHigh + lows[k]));
          record(candidate(baseLow + highs[k], baseHigh + highs[k]));
        }
        const needsSearch = lows.some((low, k) => {
          const possible = candidate(baseLow + low, baseHigh + highs[k]);
          return possible !== undefined && possible !== best && Math.abs(possible - desired) <= distance;
        });
        if (!needsSearch) continue;
      }
      const pair = pointCount > indexed.count ? points.pair(pointCount) : undefined;
      const goal = total - clamp(desired, min, max);
      // With a fixed prefix interval both ends of the translated table still
      // increase. The two neighbors of the goal suffice, including ties.
      function neighbors(low: number, high: number) {
        if (pair) {
          let result: number | undefined;
          for (const sum of adjacentSums(pair[0], pair[1], goal - high, goal - low)) {
            const value = candidate(low + sum, high + sum);
            if (value !== undefined && (result === undefined ||
                Math.abs(value - desired) <= Math.abs(result - desired))) result = value;
          }
          return result;
        }
        let left = 0, right = table.length;
        while (left < right) {
          const mid = Math.floor((left + right) / 2);
          if (high + table[mid][1] < goal) left = mid + 1;
          else right = mid;
        }
        let result: number | undefined;
        for (let j = Math.max(0, left - 1); j <= Math.min(left, table.length - 1); j++) {
          const value = candidate(low + table[j][0], high + table[j][1]);
          if (value !== undefined && (result === undefined ||
              Math.abs(value - desired) <= Math.abs(result - desired))) result = value;
        }
        return result;
      }

      // Split the remaining choices by the number opened. For r of the
      // first k panes, their minimum sum is at least the r smallest minima;
      // their maximum sum is at most the r largest maxima among those k.
      const rest = pair ? bands.slice(0, n - weightCount).concat(
        weights.slice(pointCount, weightCount).map(w => [w, w] as Range)) : optional.slice(indexed.count, n);
      rest.sort((a, b) => a[1] - b[1]);
      const lows = rest.map(([low]) => low);
      const openLow = partialSums(lows);
      const smallest = partialSums(lows.sort((a, b) => a - b));
      const largest = partialSums(rest.map(([, high]) => high));
      for (let opened = 0; opened <= rest.length && best !== bound; opened++) {
        const stack = [{ k: rest.length, r: opened, low: baseLow, high: baseHigh }];
        while (stack.length && best !== bound) {
          const { k, r, low, high } = stack.pop()!;
          if (r === 0 || r === k) {
            const value = neighbors(low + openLow[r], high + largest[r]);
            if (value !== undefined) record(value);
            continue;
          }
          // Widen the pruning envelope for floating point subtraction.
          const minSum = low + smallest[r] - tolerance;
          const maxSum = high + (largest[k] - largest[k - r]) + tolerance;
          const optimistic = pair
            ? candidate(minSum, maxSum + pair[0].at(-1)! + pair[1].at(-1)!)
            : neighbors(minSum, maxSum);
          if (optimistic === undefined || Math.abs(optimistic - desired) > distance ||
              optimistic === best) continue;
          const [a, b] = rest[k - 1];
          stack.push({ k: k - 1, r, low, high },
            { k: k - 1, r: r - 1, low: low + a, high: high + b });
        }
      }
    }
    return best;
  }

  return closest;
}

export function prepareBoundaries(panels: readonly Pane[], sizes: Sizes, closest = prepareConstraints(panels)) {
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
