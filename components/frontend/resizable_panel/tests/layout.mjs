import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { fits, prepareBoundaries } from "../src/layout.ts";

// Enumerate whole layouts on a small integer grid independently of the solver.
// Integer bounds and targets mean an interval's closest point is on this grid.
const pane = (id, min, max, collapsible) => ({ id, min, max, collapsible, label: id, content: id });
let comparisons = 0;
for (const fixed of [true, false]) {
  const panels = [pane("a", 5, 90, true), pane("b", 10, fixed ? 10 : 35, true),
    pane("c", 20, fixed ? 20 : 30, true), pane("d", 25, fixed ? 25 : 50, true)];
  const options = panels.map(({ min, max }) =>
    [0, ...Array.from({ length: (max - min) / 5 + 1 }, (_, i) => min + i * 5)]);
  const layouts = [];
  for (const a of options[0]) for (const b of options[1])
    for (const c of options[2]) for (const d of options[3])
      if (a + b + c + d === 100) layouts.push({ a, b, c, d });
  for (const start of layouts) {
    const { target, move } = prepareBoundaries(panels, start);
    for (let i = 0; i < panels.length - 1; i++) {
      const id = panels[i].id;
      const prefix = panels.slice(0, i);
      const candidates = layouts.filter(layout => prefix.every(p => start[p.id] === layout[p.id]));
      for (let delta = -100; delta <= 100; delta += 5) {
        for (const key of [true, false]) {
          const wanted = start[id] + delta;
          const reachable = candidates.map(layout => layout[id]).filter(value =>
            !key || Math.sign(value - start[id]) === Math.sign(delta));
          reachable.sort((x, y) => Math.abs(x - wanted) - Math.abs(y - wanted) || x - y);
          const expected = reachable[0] ?? start[id];
          const next = move(i, delta, key);
          assert.equal(target(i, delta, key), expected);
          assert.equal(next[id], expected);
          assert(fits(panels, next));
          assert(prefix.every(p => next[p.id] === start[p.id]));
          comparisons++;
        }
      }
    }
  }
}
console.log({ comparisons });

// Cross the index budget with both discrete and nonzero-width intervals.
// Stream just the small reference case; each combination gives a continuous
// interval for the main pane, independently of how the implementation splits.
const mixed = Array.from({ length: 14 }, (_, i) => {
  const min = 1 + 2 ** i / 65536;
  return pane(String(i), min, min + (i % 4 === 0 ? 1 / 1048576 : 0), true);
});
const main = pane("main", 0, 100, false);
const closed = Object.fromEntries([["main", 100], ...mixed.map(p => [p.id, 0])]);
const engine = prepareBoundaries([main, ...mixed], closed);
for (const delta of [-100, -10.63, -7.5, -6.12345, -5, -2.25, -0.5]) {
  let expected = 100;
  for (let mask = 0; mask < 2 ** mixed.length; mask++) {
    let low = 100, high = 100;
    for (let i = 0; i < mixed.length; i++) {
      if (mask & (1 << i)) { low -= mixed[i].max; high -= mixed[i].min; }
    }
    const wanted = 100 + delta;
    const value = Math.max(low, Math.min(high, wanted));
    if (Math.abs(wanted - value) < Math.abs(wanted - expected) ||
        (Math.abs(wanted - value) === Math.abs(wanted - expected) && value < expected)) expected = value;
  }
  assert.equal(engine.target(0, delta, false), expected);
  const next = engine.move(0, delta, false);
  assert.equal(next.main, expected);
  assert(fits([main, ...mixed], next));
}
console.log("14 optional ranges: 7 streamed exhaustive comparisons passed");

for (const [name, count, weight] of [
  ["equal", 20, () => 1.5],
  ["repeated", 96, () => 0.75],
  ["distinct", 22, i => 1 + 2 ** i / 2 ** 24],
  ["descending", 20, i => 1.5 + 2 ** (-i - 2)],
  ["ascending", 21, i => 2 + 2 ** (i - 21)],
]) {
  const panels = [pane("main", 0, 100, false),
    ...Array.from({ length: count }, (_, i) => pane(String(i), weight(i), weight(i), true))];
  const closed = Object.fromEntries(panels.map(p => [p.id, p.id === "main" ? 100 : 0]));
  const allOpen = 100 - panels.slice(1).reduce((sum, p) => sum + p.min, 0);
  let maxMs = 0;
  for (const start of [closed, { ...closed, 0: weight(0), main: 100 - weight(0) }, closed]) {
    const before = performance.now();
    const { target, move } = prepareBoundaries(panels, start);
    for (let i = 0; i < count; i++) {
      assert(target(i, -100, true) <= start[panels[i].id]);
      assert(target(i, 100, true) >= start[panels[i].id]);
    }
    assert.equal(target(0, -100, true), allOpen);
    assert.equal(target(0, 100, true), 100);
    let last = 100;
    for (const delta of [-1, -2.37, -5, -6.41, -10, -10.55, -100]) {
      const next = move(0, delta, delta === -5 || delta === -100);
      assert(fits(panels, next));
      assert(next.main <= last);
      if (delta === -5) assert(next.main < start.main);
      last = next.main;
      if (name === "distinct" && start.main === 100 && delta === -5) {
        // Five smallest weights make the unique closest sum to exactly 5%.
        assert.equal(next.main, 95 - 31 / 2 ** 24);
      }
    }
    assert.equal(last, allOpen);
    maxMs = Math.max(maxMs, performance.now() - before);
  }
  console.log({ name, count, maxMs, rssKiB: process.resourceUsage().maxRSS });
}
