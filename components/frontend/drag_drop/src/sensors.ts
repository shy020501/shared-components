import { KeyboardSensor, PointerSensor, type DragDropManager } from "@dnd-kit/react";

function ignored(event: KeyboardEvent) {
  return event.defaultPrevented || event.isComposing || event.keyCode === 229;
}

function ownsKey(handle: Element | undefined, event: KeyboardEvent) {
  return handle?.matches(":focus") && event.composedPath().includes(handle);
}

class HandleKeyboard extends KeyboardSensor {
  protected override handleKeyDown(...args: Parameters<KeyboardSensor["handleKeyDown"]>) {
    const [event, source] = args;
    if (ignored(event) || !ownsKey(source.handle, event) || (event.repeat && event.key === " ")) return;
    super.handleKeyDown(...args);
  }
}

class HandlePointer extends PointerSensor {
  protected override handleKeyDown(event: KeyboardEvent) {
    if (ignored(event) || !ownsKey(this.manager.dragOperation.source?.handle, event)) return;
    super.handleKeyDown(event);
  }
}

export const sensors = [
  { ...PointerSensor.configure({ activationConstraints: [] }), plugin: HandlePointer },
  { ...KeyboardSensor.configure({
    preventActivation: (event, source) => ignored(event) || event.repeat || !ownsKey(source.handle, event),
    keyboardCodes: {
      start: ["Space"], end: ["Space"], cancel: ["Escape", "Tab"],
      up: ["ArrowUp"], down: ["ArrowDown"], left: ["ArrowLeft"], right: ["ArrowRight"],
    },
  }), plugin: HandleKeyboard },
];

// An engine stop may be caused by resize or teardown, without a user commit.
export function confirmed(manager: DragDropManager, event?: Event) {
  const { activatorEvent, source } = manager.dragOperation;
  if (activatorEvent instanceof PointerEvent) {
    return event instanceof PointerEvent && event.type === "pointerup" &&
      event.pointerId === activatorEvent.pointerId;
  }
  return activatorEvent instanceof KeyboardEvent && event instanceof KeyboardEvent &&
    event.type === "keydown" && event.key === " " && ownsKey(source?.handle, event);
}

export function bindLifetime(manager: DragDropManager, event: Event | undefined, leave: () => void) {
  const { controller, source } = manager.dragOperation;
  const signal = controller!.signal;
  const handle = source?.handle;
  const cancel = (event: Event) => manager.actions.stop({ canceled: true, event });
  window.addEventListener("blur", cancel, { signal });
  window.addEventListener("resize", cancel, { signal });
  if (handle instanceof HTMLElement) {
    handle.addEventListener("blur", event => {
      // Removing a focused row during a commit must still result in "changed".
      if (event.relatedTarget) leave();
      else queueMicrotask(() => {
        if (!signal.aborted && !handle.matches(":focus")) leave();
      });
    }, { signal });
  }
  if (!(event instanceof PointerEvent)) return;
  const { body } = document;
  const { pointerId } = event;
  body.addEventListener("lostpointercapture", lost => {
    if (lost.pointerId === pointerId) cancel(lost);
  }, { signal });
  // Escape, prop changes and unmount can all precede the native pointerup.
  signal.addEventListener("abort", () => {
    for (const sensor of manager.sensors) {
      if (sensor instanceof PointerSensor) sensor.destroy();
    }
    if (body.hasPointerCapture(pointerId)) body.releasePointerCapture(pointerId);
  }, { once: true });
  if (handle instanceof HTMLElement) handle.focus({ preventScroll: true });
}
