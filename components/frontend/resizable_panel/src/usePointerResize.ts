import { useLayoutEffect, useRef, type PointerEvent, type RefObject } from "react";

type Drag = {
  handle: HTMLDivElement;
  pointerId: number;
  origin: number;
  available: number;
  initial: number;
  next: number;
};

// The engine suppresses the next document click even on mid-drag removal.
// Own capture on our handles only, then use Panel.resize for the actual layout.
export function usePointerResize(
  element: RefObject<HTMLDivElement | null>,
  revision: string,
  horizontal: boolean,
  blocked: boolean,
  resize: (handle: HTMLDivElement, size: number) => void,
) {
  const active = useRef<Drag | null>(null);

  function discard() {
    const drag = active.current;
    if (!drag) return;
    active.current = null;
    const { handle, pointerId } = drag;
    handle.style.removeProperty("--sc-drag-offset");
    handle.removeAttribute("data-preview");
    if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
  }

  // Invalidate on every committed replacement, even A -> B -> A. Clearing
  // before release also makes any subsequent lostpointercapture harmless.
  useLayoutEffect(() => discard, [revision, horizontal, blocked]);

  useLayoutEffect(() => {
    const group = element.current!;
    const view = group.ownerDocument.defaultView!;
    function start(event: globalThis.PointerEvent) {
      const handle = event.target;
      if (!(handle instanceof view.HTMLDivElement) || handle.parentElement !== group ||
          !handle.classList.contains("sc-panel-handle") || event.defaultPrevented) return;
      // Run before the library's document capture listener. Other targets keep
      // their native behavior, including scrolling both axes within content.
      event.preventDefault();
      if (blocked || !event.isPrimary || event.button !== 0 || active.current) return;
      const axis = horizontal ? "width" : "height";
      const available = Array.from(group.children).reduce((sum, node) =>
        node.getAttribute("role") === "region" ? sum + node.getBoundingClientRect()[axis] : sum, 0);
      if (!available) return;
      const initial = Number(handle.getAttribute("aria-valuenow"));
      handle.setPointerCapture(event.pointerId);
      active.current = { handle, pointerId: event.pointerId, available, initial,
        origin: horizontal ? event.clientX : event.clientY, next: initial };
      handle.focus({ preventScroll: true });
    }
    view.addEventListener("pointerdown", start, true);
    view.addEventListener("blur", discard);
    view.addEventListener("pagehide", discard);
    return () => {
      view.removeEventListener("pointerdown", start, true);
      view.removeEventListener("blur", discard);
      view.removeEventListener("pagehide", discard);
    };
  }, [element, horizontal, blocked]);

  function move(event: PointerEvent<HTMLDivElement>) {
    const drag = active.current;
    if (!drag || event.pointerId !== drag.pointerId || event.currentTarget !== drag.handle) return;
    const { handle, available, initial, origin } = drag;
    const delta = (horizontal ? event.clientX : event.clientY) - origin;
    const min = Number(handle.getAttribute("aria-valuemin"));
    const max = Number(handle.getAttribute("aria-valuemax"));
    drag.next = Math.min(max, Math.max(min, initial + delta * 100 / available));
    handle.style.setProperty("--sc-drag-offset", (drag.next - initial) * available / 100 + "px");
    handle.setAttribute("data-preview", "");
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const drag = active.current;
    if (!drag || event.pointerId !== drag.pointerId || event.currentTarget !== drag.handle) return;
    if (event.type === "pointerup") move(event);
    discard();
    if (drag.next !== drag.initial) resize(drag.handle, drag.next);
  }

  return { onPointerMove: move, onPointerUp: finish, onPointerCancel: finish,
    onLostPointerCapture: finish };
}
