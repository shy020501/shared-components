import { Fragment, useId, useLayoutEffect, useReducer, useRef, useState } from "react";
import { Group, Panel, Separator, type GroupImperativeHandle } from "react-resizable-panels";
import { collapse, equalSizes, fits, fromEngine, restore, same, validate,
  type ResizablePanelProps, type Sizes } from "./layout";
import "./panels.css";

export function ResizablePanel(props: ResizablePanelProps) {
  const ids = validate(props);
  return <Split key={JSON.stringify(ids)} {...props} ids={ids} />;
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
  const gestureStart = useRef<Sizes | null>(null);
  const history = useRef(new Map<string, Sizes>());
  const [blocked, setBlocked] = useState(false);
  const [notice, setNotice] = useState("");
  const [, reconcile] = useReducer(n => n + 1, 0);
  const horizontal = orientation === "horizontal";

  useLayoutEffect(() => {
    const node = element.current!;
    function measure() {
      const length = horizontal ? node.clientWidth : node.clientHeight;
      setBlocked(length <= (ids.length - 1) * 24);
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [horizontal, ids.length]);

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
    const folded = current[id] === 0;
    const next = folded ? history.current.get(id) ?? equalSizes(panels)
      : collapse(panels, current, id);
    if (folded && next[id] === 0) {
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
            aria-expanded={current[id] > 0} disabled={blocked} onClick={() => toggle(id)}>
            {label} {current[id] === 0 ? "펼치기" : "접기"}
          </button>
        ))}
      </div>
      <Group groupRef={group} elementRef={element} orientation={orientation}
        defaultLayout={layout} disableCursor disabled={blocked}
        resizePreviewMode="separator" resizeTargetMinimumSize={{ fine: 24, coarse: 24 }}
        style={{ overflow: "visible", minHeight: 0, minWidth: 0 }}
        onLayoutChanged={(result, meta) => {
          if (!meta.isUserInteraction) return;
          reconcile();
          // A new controlled layout supersedes an unfinished pointer preview.
          const start = gestureStart.current;
          gestureStart.current = null;
          if (start && !same(start, current)) return;
          propose(fromEngine(panels, panels.map(({ id }) => result[domIds.get(id)!])));
        }}>
        {panels.map(({ id, label, content, min = 0, max = 100, collapsible }, i) => (
          <Fragment key={id}>
            <Panel id={domIds.get(id)} role="region" aria-label={label}
              minSize={min + "%"} maxSize={max + "%"} collapsible={collapsible}
              style={{ minWidth: 0, minHeight: 0 }}>
              <div hidden={current[id] === 0}>{content}</div>
            </Panel>
            {i < panels.length - 1 && (
              <Separator className="sc-panel-handle" disabled={blocked} disableDoubleClick
                aria-label={label + " 크기"} aria-valuetext={Number(current[id].toFixed(3)) + "%"}
                preview={<div className="sc-panel-preview" />}
                onPointerDownCapture={event => {
                  if (event.isPrimary) gestureStart.current = current;
                }}
                onKeyDownCapture={event => {
                  gestureStart.current = null;
                  if (event.nativeEvent.isComposing || blocked) {
                    event.preventDefault();
                  } else if (event.key === "Enter" && collapsible) {
                    event.preventDefault();
                    toggle(id);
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
