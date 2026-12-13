import { useId, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { describe, korean, label, type Notice } from "./messages";
import { DragDropProvider, DragOverlay, useDroppable, type DragDropManager } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import { adjacent, destination, groupKey, itemKey, permits, same, validate,
  type DragDropProps, type Move, type Position, type Reason, type Start } from "./model";
import { bindLifetime, confirmed, sensors } from "./sensors";
import "./drag.css";

type Session = {
  manager: DragDropManager;
  start: Start;
  order: string;
  candidate?: { move: Move; allowed: boolean };
};

function Row({ props, itemId, position, help, isDragging, targeted }: {
  props: DragDropProps; itemId: string; position: Position; help: string; isDragging: boolean; targeted: boolean;
}) {
  // Keep the registered sortable positions tied to the controlled DOM.
  const { ref, handleRef } = useSortable({
    id: itemKey(itemId), group: groupKey(position.groupId), index: position.index,
    plugins: [], transition: null,
  });
  const item = { itemId, position };
  const button = props.messages?.button ?? korean.button;
  return <li ref={ref} className="sc-dd-row" data-sc-target={targeted}>
    <button type="button" ref={handleRef} data-sc-handle={itemId}
      aria-label={label(props.messages?.handle?.(itemId), itemId + " " + button)}
      aria-describedby={help} aria-pressed={isDragging}>
      {props.renderHandle ? props.renderHandle(item) : button}
    </button>
    <div>{props.renderItem ? props.renderItem({ ...item, dragging: isDragging }) : itemId}</div>
  </li>;
}

function Column({ props, group, help, active, target }: {
  props: DragDropProps; group: DragDropProps["groups"][number]; help: string; active?: string; target?: string;
}) {
  const { ref } = useDroppable({ id: groupKey(group.id) });
  return <section aria-label={group.id} className="sc-dd-column">
    <strong>{group.id}</strong>
    <ol className="sc-dd-list" aria-label={group.id}>
      {group.items.map((itemId, index) => <Row key={itemId} props={props} itemId={itemId}
        isDragging={active === itemId} targeted={target === itemKey(itemId)}
        position={{ groupId: group.id, index }} help={help} />)}
    </ol>
    <div className="sc-dd-end" ref={ref} data-sc-target={target === groupKey(group.id)}>
      {group.items.length ? props.messages?.end ?? korean.end : props.messages?.empty ?? korean.empty}
    </div>
  </section>;
}

// An overlapping overlay is not a pointer hit. Check the actual release point
// too, since pointerup can beat the engine's next animation frame.
function hit(manager: DragDropManager, x: number, y: number) {
  const root = manager.dragOperation.source?.element?.getRootNode();
  const element = (root instanceof ShadowRoot ? root : document).elementFromPoint(x, y);
  if (element) {
    for (const target of manager.registry.droppables) {
      if (target.element?.contains(element)) return { element, key: target.id };
    }
  }
  return { element, key: undefined };
}

export function DragDrop(props: DragDropProps) {
  const order = validate(props);
  const help = useId();
  const root = useRef<HTMLDivElement>(null);
  const active = useRef<Session | null>(null);
  const restore = useRef<string | null>(null);
  const latest = useRef(props);
  const [target, setTarget] = useState<string>();
  const [notice, setNotice] = useState<Notice>();
  const [overlay, setOverlay] = useState<Start | null>(null);

  useLayoutEffect(() => () => {
    const session = active.current;
    active.current = null;
    restore.current = null;
    session?.manager.actions.stop({ canceled: true });
  }, []);

  function report(session: Session, move: Move, allowed: boolean, final: boolean) {
    setNotice({ kind: "move", move, allowed });
    const last = session.candidate;
    if (!last || !same(last.move.to, move.to) || last.allowed !== allowed) {
      session.candidate = { move, allowed };
      try {
        const notify = latest.current.onMove;
        if (notify) {
          // A release may be the first observation of a candidate. Commit
          // synchronous host changes before the final policy check.
          if (final) flushSync(() => notify({ move, allowed }));
          else notify({ move, allowed });
        }
      } catch (error) {
        // A final pointer hit can arrive after the engine has already stopped.
        abandon(session, "cancelled");
        throw error;
      }
    }
  }

  function candidate(session: Session, to: Position, final = false) {
    const move = Object.freeze({ ...session.start, to: Object.freeze(to) });
    const allowed = permits(latest.current, move);
    report(session, move, allowed, final);
    if (!final || active.current !== session) return;
    if (session.order !== validate(latest.current)) return finish(session, "changed");
    if (same(session.start.from, to)) return finish(session, "unchanged");
    let decision = permits(latest.current, move);
    if (decision !== allowed) {
      // Report both possible states at most once on release. Even if the
      // host flips policy again, no notification may follow the final check.
      report(session, move, decision, true);
      if (active.current !== session) return;
      if (session.order !== validate(latest.current)) return finish(session, "changed");
      decision = permits(latest.current, move);
    }
    finish(session, decision ? undefined : "denied");
  }

  function finish(session: Session, reason?: Reason, restoreFocus = true) {
    if (active.current !== session) return;
    active.current = null;
    const { itemId } = session.start;
    restore.current = restoreFocus ? itemId : null;
    setOverlay(null);
    setTarget(undefined);
    if (reason) {
      setNotice({ kind: "cancel", start: session.start, reason });
      latest.current.onCancel?.({ ...session.start, reason });
    } else {
      const { move } = session.candidate!;
      setNotice({ kind: "drop", move });
      latest.current.onDrop(move);
    }
  }

  function abandon(session: Session, reason: Reason, restoreFocus = true) {
    try {
      finish(session, reason, restoreFocus);
    } finally {
      session.manager.actions.stop({ canceled: true });
    }
  }

  useLayoutEffect(() => {
    latest.current = props;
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
    <div id={help}>{props.messages?.instructions ?? korean.instructions}</div>
    <DragDropProvider sensors={sensors}
      // 0.5.4 preset: retain Feedback for DragOverlay, use our own live region.
      plugins={defaults => defaults.slice(3, 4)}
      onDragStart={({ operation, nativeEvent }, manager) => {
        const key = operation.source?.id;
        const from = destination(props.groups, key);
        // The host may have changed focus since the sensor accepted Space.
        if (!from || typeof key !== "string" ||
            (nativeEvent instanceof KeyboardEvent && !operation.source?.handle?.matches(":focus"))) {
          manager.actions.stop({ canceled: true });
          return;
        }
        const start = Object.freeze({ itemId: key.slice("item:".length), from: Object.freeze(from) });
        const session = { manager, start, order };
        active.current = session;
        // Clear the old preview on blur at the same priority as the new focus,
        // before the engine schedules its lower-priority dragend transition.
        bindLifetime(manager, nativeEvent, () => abandon(session, "cancelled", false));
        if (active.current !== session) return;
        setOverlay(start);
        setNotice({ kind: "start", start });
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
        const { element, key } = hit(manager, x, y);
        // Crossing the gap between a row and its trailing slot can keep the
        // same insertion index. Only leaving the board resets that visit.
        if (!root.current?.contains(element)) active.current.candidate = undefined;
        void manager.actions.setDropTarget(event.collisions.find(c => c.id === key)?.id);
      }}
      onDragOver={({ operation }) => {
        const session = active.current;
        if (!session) return;
        const to = destination(props.groups, operation.target?.id, session.start.from);
        if (to) {
          setTarget(String(operation.target!.id));
          candidate(session, to);
        } else {
          setTarget(undefined);
          setNotice({ kind: "outside" });
        }
      }}
      onDragEnd={({ canceled, nativeEvent, operation }, manager) => {
        const session = active.current;
        if (!session) return;
        if (session.order !== order) return finish(session, "changed");
        if (canceled || !confirmed(manager, nativeEvent)) {
          return finish(session, "cancelled", nativeEvent?.type !== "blur");
        }
        const { from } = session.start;
        const pointer = nativeEvent instanceof PointerEvent;
        const key = pointer ? hit(manager, nativeEvent.clientX, nativeEvent.clientY).key
          : operation.target?.id ?? operation.source?.id;
        const to = destination(props.groups, key, from);
        if (!to) return finish(session, "outside");
        candidate(session, to, true);
      }}>
      <div className="sc-dd-groups">
        {props.groups.map(group => <Column key={group.id} props={props} group={group}
          target={target} active={overlay?.itemId} help={help} />)}
      </div>
      <DragOverlay dropAnimation={null}>
        {overlay && <div aria-hidden="true" inert className="sc-dd-preview">
          {props.renderOverlay ? props.renderOverlay(overlay) : overlay.itemId}
        </div>}
      </DragOverlay>
    </DragDropProvider>
    <div className="sc-dd-status" role="status" aria-atomic="true">{describe(notice, props.messages)}</div>
  </div>;
}
