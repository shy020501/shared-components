import { Fragment, useId, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { Group, Panel, Separator, type GroupImperativeHandle } from "react-resizable-panels";
import { collapse, equalSizes, fits, fromEngine, prepareBoundaries, prepareConstraints, restore, same, validate,
  type ResizablePanelProps, type Sizes } from "./layout";
import { usePointerResize } from "./usePointerResize";
import "./panels.css";

export function ResizablePanel(props: ResizablePanelProps) {
  const ids = validate(props);
  return <Split key={JSON.stringify(ids)} {...props} ids={ids} />;
}

// The observer stays mounted across constraint changes. Keep its callback in
// a scope that owns only the DOM measurement, independent of the layout index.
function observeSpace(node: HTMLDivElement, horizontal: boolean, count: number, setBlocked: (value: boolean) => void) {
  function measure() {
    const length = horizontal ? node.clientWidth : node.clientHeight;
    setBlocked(length <= (count - 1) * 24);
  }
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(node);
  return () => observer.disconnect();
}

function Split({
  ids, panels, sizes, initialSizes, orientation = "horizontal",
  className, renderHandle, onSizesChange,
}: ResizablePanelProps & { ids: string[] }) {
  const prefix = useId();
  // Never expose host keys (including "__proto__") to DOM or engine dictionaries.
  const domIds = new Map(ids.map((id, i) => [id, prefix + "-pane-" + i]));
  const group = useRef<GroupImperativeHandle>(null);
  const element = useRef<HTMLDivElement>(null);
  const [local, setLocal] = useState(() => {
    const start = sizes === undefined ? initialSizes : sizes;
    return start === undefined ? equalSizes(panels) : restore(panels, start);
  });
  const current = sizes !== undefined ? restore(panels, sizes)
    : fits(panels, local) ? local : equalSizes(panels);
  const layout = Object.fromEntries(panels.map(({ id }) => [domIds.get(id)!, current[id]]));
  const previous = useRef(current);
  const [display, setDisplay] = useState(layout);
  const [zeroPixels, setZeroPixels] = useState<ReadonlySet<string>>(new Set());
  const history = useRef(new Map<string, Sizes>());
  const [blocked, setBlocked] = useState(false);
  const [notice, setNotice] = useState("");
  const [, reconcile] = useReducer(n => n + 1, 0);
  const horizontal = orientation === "horizontal";

  const constraintKey = JSON.stringify(panels.map(({ id, min, max, collapsible }) => [id, min, max, collapsible]));
  const constraints = useMemo(() => prepareConstraints(panels), [constraintKey]);
  useLayoutEffect(() => constraints.release, [constraints]);
  const revision = JSON.stringify([constraintKey, panels.map(({ id }) => current[id])]);
  const boundaries = useMemo(() => prepareBoundaries(panels, current, constraints), [revision]);
  const limits = useMemo(() => panels.slice(0, -1).map((_, i) => ({
    low: boundaries.target(i, -100, true), high: boundaries.target(i, 100, true),
  })), [boundaries]);
  function project(handle: HTMLDivElement, delta: number, key = false) {
    const index = panels.findIndex(({ id }) => domIds.get(id) === handle.getAttribute("aria-controls"));
    if (index < 0) return { sizes: current, offset: 0 };
    const id = panels[index].id;
    const next = boundaries.move(index, Number(delta.toFixed(3)), key);
    return { sizes: next, offset: next[id] - current[id] };
  }
  const pointer = usePointerResize(element, revision, horizontal, blocked, project, propose);

  function acceptLayout(result: Sizes) {
    reconcile();
    propose(fromEngine(panels, panels.map(({ id }) => result[domIds.get(id)!])));
  }

  function folded(id: string) {
    return current[id] === 0 || display[domIds.get(id)!] === 0;
  }

  useLayoutEffect(() => observeSpace(element.current!, horizontal, ids.length, setBlocked),
    [horizontal, ids.length]);

  // The engine includes borrowing across earlier separators in its bounds.
  // A collapse gap can make those limits unreachable with the prefix anchored.
  // Keep the engine's separator, controls, focus and current value. Reconcile
  // just the two limits when its own layout subscription repaints them.
  useLayoutEffect(() => {
    const handles = element.current!.querySelectorAll(":scope > .sc-panel-handle");
    const entries = Array.from(handles, (handle, i) => ({ handle, ...limits[i] }));
    function sync() {
      for (const { handle, low, high } of entries) {
        const now = Number(handle.getAttribute("aria-valuenow"));
        const min = String(Math.min(now, Number(low.toFixed(3))));
        const max = String(Math.max(now, Number(high.toFixed(3))));
        if (handle.getAttribute("aria-valuemin") !== min) handle.setAttribute("aria-valuemin", min);
        if (handle.getAttribute("aria-valuemax") !== max) handle.setAttribute("aria-valuemax", max);
      }
    }
    const observer = new MutationObserver(sync);
    for (const handle of handles) observer.observe(handle, { attributes: true,
      attributeFilter: ["aria-valuemin", "aria-valuemax", "aria-valuenow"] });
    sync();
    return () => observer.disconnect();
  }, [limits, display]);

  // Track only committed transitions. A rejected controlled proposal must never
  // replace the last expanded snapshot. Also reconcile after a rejected gesture.
  useLayoutEffect(() => {
    if (!same(previous.current, current)) {
      for (const { id, collapsible } of panels) {
        if (collapsible && current[id] === 0 && previous.current[id] > 0) {
          history.current.set(id, previous.current);
        } else if (current[id] > 0) {
          history.current.delete(id);
        }
      }
      previous.current = current;
      setNotice("");
    }
    if (!same(local, current)) setLocal(current);
    if (!blocked) group.current?.setLayout(layout);

    const node = element.current!;
    const focused = node.ownerDocument.activeElement;
    if (!focused || !node.contains(focused)) return;
    for (const panel of Array.from(node.children)) {
      if (!panel.contains(focused) || !panel.querySelector(".sc-panel-content[hidden]")?.contains(focused)) continue;
      const actions = node.previousElementSibling?.children;
      const button = Array.from(actions ?? []).find(el => el.getAttribute("aria-controls") === panel.id);
      const fallback = panel.nextElementSibling ?? panel.previousElementSibling;
      ((button ?? fallback) as HTMLElement | null)?.focus();
      break;
    }
  });

  function propose(next: Sizes) {
    if (blocked) return;
    if (!fits(panels, next)) {
      setNotice("현재 크기 제한으로 배치를 변경할 수 없습니다.");
      return;
    }
    setNotice("");
    if (same(current, next)) return;
    if (sizes === undefined) setLocal(next);
    onSizesChange?.(next);
  }

  function toggle(id: string) {
    const next = folded(id) ? history.current.get(id) ?? equalSizes(panels)
      : collapse(panels, current, id);
    if (folded(id) && Number(next[id].toFixed(3)) === 0) {
      setNotice("현재 크기 제한으로 펼칠 수 없습니다.");
      return;
    }
    propose(next);
  }

  return (
    <div className={["sc-resizable", className].filter(Boolean).join(" ")}>
      <div className="sc-panel-actions">
        {panels.map(({ id, label, collapsible }) => collapsible && (
          <button key={id} type="button" aria-controls={domIds.get(id)}
            aria-expanded={!folded(id)} disabled={blocked} onClick={() => toggle(id)}>
            {label} {folded(id) ? "펼치기" : "접기"}
          </button>
        ))}
      </div>
      <Group className="sc-panel-group" groupRef={group} elementRef={element} orientation={orientation}
        defaultLayout={layout} disableCursor disabled={blocked}
        resizeTargetMinimumSize={{ fine: 0, coarse: 0 }}
        style={{ overflow: "visible", minHeight: 0, minWidth: 0 }}
        onLayoutChange={setDisplay}
        onLayoutChanged={(result, meta) => {
          if (meta.isUserInteraction) acceptLayout(result);
        }}>
        {panels.map(({ id, label, content, min = 0, max = 100, collapsible }, i) => (
          <Fragment key={id}>
            <Panel id={domIds.get(id)} role="region" aria-label={label}
              minSize={min + "%"} maxSize={max + "%"} collapsible={collapsible}
              className="sc-panel-scroll"
              onResize={({ inPixels }) => setZeroPixels(previous => {
                if (previous.has(id) === (inPixels === 0)) return previous;
                const next = new Set(previous);
                if (inPixels === 0) next.add(id);
                else next.delete(id);
                return next;
              })}
              style={{ minWidth: 0, minHeight: 0 }}>
              <div className="sc-panel-content" hidden={folded(id) || zeroPixels.has(id)}>{content}</div>
            </Panel>
            {i < panels.length - 1 && (
              <Separator className="sc-panel-handle" disabled={blocked} disableDoubleClick
                aria-label={label + " 크기"} aria-valuetext={display[domIds.get(id)!] + "%"}
                {...pointer}
                onKeyDownCapture={event => {
                  if (event.nativeEvent.isComposing || blocked) {
                    event.preventDefault();
                  } else if (event.key === "Enter" && collapsible) {
                    event.preventDefault();
                    toggle(id);
                  } else {
                    const delta = event.key === "Home" ? -100 : event.key === "End" ? 100
                      : event.key === (horizontal ? "ArrowLeft" : "ArrowUp") ? -5
                      : event.key === (horizontal ? "ArrowRight" : "ArrowDown") ? 5 : 0;
                    if (delta) {
                      event.preventDefault();
                      propose(project(event.currentTarget, delta, true).sizes);
                    }
                  }
                }}>
                <span aria-hidden="true" inert>
                  {renderHandle ? renderHandle({
                    beforeId: id, afterId: panels[i + 1].id, orientation, sizes: current,
                  }) : horizontal ? "⋮" : "⋯"}
                </span>
              </Separator>
            )}
          </Fragment>
        ))}
      </Group>
      <div role="status">{blocked ? "공간을 넓히면 크기를 조절할 수 있습니다." : notice}</div>
    </div>
  );
}
