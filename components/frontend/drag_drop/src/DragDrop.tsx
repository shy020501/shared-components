import { useId, useLayoutEffect, useRef, useState } from "react";
import { DragDropProvider, DragOverlay, useDroppable, type DragDropManager } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import { adjacent, destination, groupKey, itemKey, permits, same, validate,
  type DragDropProps, type Move, type Position, type Reason, type Start } from "./model";
import { bindLifetime, sensors } from "./sensors";
import "./drag.css";

type Session = {
  manager: DragDropManager;
  start: Start;
  order: string;
  candidate?: { move: Move; allowed: boolean };
};

const reasons: Record<Reason, string> = {
  denied: "이동 금지", outside: "영역 밖", unchanged: "제자리",
  changed: "목록 변경", cancelled: "사용자 취소",
};
const location = (p: Position) => p.groupId + " " + (p.index + 1) + "번째";

function Row({ props, itemId, position, help, isDragging, targeted }: {
  props: DragDropProps; itemId: string; position: Position; help: string; isDragging: boolean; targeted: boolean;
}) {
  // Keep the registered sortable positions tied to the controlled DOM.
  const { ref, handleRef } = useSortable({
    id: itemKey(itemId), group: groupKey(position.groupId), index: position.index,
    plugins: [], transition: null,
  });
  const item = { itemId, position };
  return <li ref={ref} className="sc-dd-row" data-sc-target={targeted}>
    <button type="button" ref={handleRef} data-sc-handle={itemId}
      aria-label={itemId + " 이동"} aria-describedby={help} aria-pressed={isDragging}>
      {props.renderHandle ? props.renderHandle(item) : "이동"}
    </button>
    <div>{props.renderItem ? props.renderItem({ ...item, dragging: isDragging }) : itemId}</div>
  </li>;
}

function Column({ props, group, help, active, target }: {
  props: DragDropProps; group: DragDropProps["groups"][number]; help: string; active?: string; target?: Position;
}) {
  const { ref } = useDroppable({ id: groupKey(group.id) });
  return <section aria-label={group.id} className="sc-dd-column">
    <strong>{group.id}</strong>
    <ol aria-label={group.id}>
      {group.items.map((itemId, index) => <Row key={itemId} props={props} itemId={itemId}
        isDragging={active === itemId} targeted={target?.index === index} position={{ groupId: group.id, index }} help={help} />)}
    </ol>
    <div className="sc-dd-end" ref={ref} data-sc-target={target?.index === group.items.length}>{group.items.length ? "맨 끝" : "빈 그룹"}</div>
  </section>;
}

// An overlapping overlay is not a pointer hit. Check the actual release point
// too, since pointerup can beat the engine's next animation frame.
function hit(manager: DragDropManager, x: number, y: number) {
  const element = document.elementFromPoint(x, y);
  if (!element) return;
  for (const target of manager.registry.droppables) {
    if (target.element?.contains(element)) return target.id;
  }
}

export function DragDrop(props: DragDropProps) {
  const order = validate(props);
  const help = useId();
  const root = useRef<HTMLDivElement>(null);
  const active = useRef<Session | null>(null);
  const restore = useRef<string | null>(null);
  const [target, setTarget] = useState<Position>();
  const [message, setMessage] = useState("");
  const [overlay, setOverlay] = useState<Start | null>(null);

  useLayoutEffect(() => () => {
    const session = active.current;
    active.current = null;
    restore.current = null;
    session?.manager.actions.stop({ canceled: true });
  }, []);

  function candidate(session: Session, to: Position) {
    const move = Object.freeze({ ...session.start, to: Object.freeze(to) });
    const allowed = permits(props, move);
    const last = session.candidate;
    if (!last || !same(last.move.to, to) || last.allowed !== allowed) {
      session.candidate = { move, allowed };
      setTarget(to);
      setMessage(move.itemId + " → " + location(to) + (allowed ? " 이동 가능" : " 이동 금지"));
      try {
        props.onMove?.({ move, allowed });
      } catch (error) {
        // A final pointer hit can arrive after the engine has already stopped.
        abandon(session, "cancelled");
        throw error;
      }
    }
    return allowed;
  }

  function finish(session: Session, reason?: Reason) {
    if (active.current !== session) return;
    active.current = null;
    const { itemId } = session.start;
    restore.current = itemId;
    setOverlay(null);
    setTarget(undefined);
    if (reason) {
      setMessage(itemId + " 이동 취소 · " + reasons[reason]);
      props.onCancel?.({ ...session.start, reason });
    } else {
      const { move } = session.candidate!;
      setMessage(itemId + " → " + location(move.to) + " 이동 요청");
      props.onDrop(move);
    }
  }

  function abandon(session: Session, reason: Reason) {
    try {
      finish(session, reason);
    } finally {
      session.manager.actions.stop({ canceled: true });
    }
  }

  useLayoutEffect(() => {
    const session = active.current;
    if (session && session.order !== order) abandon(session, "changed");
    if (restore.current && root.current) {
      const handles = Array.from(root.current.querySelectorAll<HTMLButtonElement>("[data-sc-handle]"));
      const handle = handles.find(el => el.dataset.scHandle === restore.current);
      restore.current = null;
      (handle ?? handles[0] ?? root.current).focus();
    }
  });

  return <div ref={root} tabIndex={-1} className={["sc-dd", props.className].join(" ")}>
    <div id={help}>Space 시작·요청, ↑↓ 위치, ←→ 그룹, Esc 취소</div>
    <DragDropProvider sensors={sensors}
      // 0.5.4 preset: retain Feedback for DragOverlay, use our own live region.
      plugins={defaults => defaults.slice(3, 4)}
      onDragStart={({ operation, nativeEvent }, manager) => {
        const key = operation.source?.id;
        const from = destination(props.groups, key);
        if (!from || typeof key !== "string") return;
        const start = Object.freeze({ itemId: key.slice("item:".length), from: Object.freeze(from) });
        active.current = { manager, start, order };
        bindLifetime(manager, nativeEvent);
        setOverlay(start);
        setMessage(start.itemId + " 이동 시작 · " + location(from));
        try {
          props.onStart?.(start);
        } catch (error) {
          if (active.current) abandon(active.current, "cancelled");
          throw error;
        }
      }}
      onDragMove={(event, manager) => {
        const session = active.current;
        if (!session || !(event.nativeEvent instanceof KeyboardEvent)) return;
        event.preventDefault();
        const { from } = session.start;
        const key = adjacent(props.groups, from, session.candidate?.move.to ?? from, event.nativeEvent.key);
        const target = key && manager.registry.droppables.get(key)?.element;
        if (!target) return;
        target.scrollIntoView({ block: "nearest", inline: "nearest" });
        const rect = target.getBoundingClientRect();
        manager.actions.move({ to: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
          propagate: false });
        void manager.actions.setDropTarget(key);
      }}
      onCollision={(event, manager) => {
        event.preventDefault();
        const op = manager.dragOperation;
        if (!active.current || op.activatorEvent instanceof KeyboardEvent) return;
        const { x, y } = op.position.current;
        const key = hit(manager, x, y);
        void manager.actions.setDropTarget(event.collisions.find(c => c.id === key)?.id);
      }}
      onDragOver={({ operation }) => {
        const session = active.current;
        if (!session) return;
        const to = destination(props.groups, operation.target?.id, session.start.from);
        if (to) candidate(session, to);
        else {
          session.candidate = undefined;
          setTarget(undefined);
          setMessage("영역 밖");
        }
      }}
      onDragEnd={({ canceled, nativeEvent, operation }, manager) => {
        const session = active.current;
        if (!session) return;
        if (session.order !== order) return finish(session, "changed");
        if (canceled) return finish(session, "cancelled");
        const { from } = session.start;
        const pointer = nativeEvent instanceof PointerEvent;
        const key = pointer ? hit(manager, nativeEvent.clientX, nativeEvent.clientY)
          : operation.target?.id ?? operation.source?.id;
        const to = destination(props.groups, key, from);
        if (!to) return finish(session, "outside");
        const allowed = candidate(session, to);
        finish(session, same(from, to) ? "unchanged" : allowed ? undefined : "denied");
      }}>
      <div className="sc-dd-groups">
        {props.groups.map(group => <Column key={group.id} props={props} group={group}
          target={target?.groupId === group.id ? target : undefined} active={overlay?.itemId} help={help} />)}
      </div>
      <DragOverlay dropAnimation={null}>
        {overlay && <div aria-hidden="true" inert className="sc-dd-preview">
          {props.renderOverlay ? props.renderOverlay(overlay) : overlay.itemId}
        </div>}
      </DragOverlay>
    </DragDropProvider>
    <div role="status" aria-atomic="true">{message}</div>
  </div>;
}
