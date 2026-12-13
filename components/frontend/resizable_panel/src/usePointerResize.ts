import { useLayoutEffect, useRef, type PointerEvent, type RefObject } from "react";
import type { Sizes } from "./layout";

type Drag = {
  handle: HTMLDivElement;
  pointerId: number;
  origin: number;
  available: number;
  lastPosition?: number;
  next?: Sizes;
};

// Global listeners live across constraint revisions. Own capture separately
// from each render's projection and commit callbacks.
function usePointerCapture(element: RefObject<HTMLDivElement | null>, revision: string, horizontal: boolean, blocked: boolean) {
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
      handle.setPointerCapture(event.pointerId);
      active.current = { handle, pointerId: event.pointerId, available,
        origin: horizontal ? event.clientX : event.clientY };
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

  return { active, discard };
}

// The engine suppresses the next document click even on mid-drag removal.
// Own capture on our handles only, and commit exactly the map used to preview.
export function usePointerResize(
  element: RefObject<HTMLDivElement | null>,
  revision: string,
  horizontal: boolean,
  blocked: boolean,
  project: (handle: HTMLDivElement, delta: number) => { sizes: Sizes; offset: number },
  commit: (next: Sizes) => void,
) {
  const { active, discard } = usePointerCapture(element, revision, horizontal, blocked);

  function move(event: PointerEvent<HTMLDivElement>) {
    const drag = active.current;
    if (!drag || event.pointerId !== drag.pointerId || event.currentTarget !== drag.handle) return;
    const { handle, available, origin } = drag;
    const position = horizontal ? event.clientX : event.clientY;
    if (position === drag.lastPosition) return;
    const delta = position - origin;
    const { sizes, offset } = project(handle, delta * 100 / available);
    drag.next = sizes;
    drag.lastPosition = position;
    handle.style.setProperty("--sc-drag-offset", offset * available / 100 + "px");
    handle.setAttribute("data-preview", "");
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const drag = active.current;
    if (!drag || event.pointerId !== drag.pointerId || event.currentTarget !== drag.handle) return;
    if (event.type === "pointerup") move(event);
    discard();
    if (drag.next) commit(drag.next);
  }

  return { onPointerMove: move, onPointerUp: finish, onPointerCancel: finish,
    onLostPointerCapture: finish };
}
