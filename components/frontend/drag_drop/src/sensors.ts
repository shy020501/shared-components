import { KeyboardSensor, PointerSensor, type DragDropManager } from "@dnd-kit/react";

class HandleKeyboard extends KeyboardSensor {
  protected override handleKeyDown(...args: Parameters<KeyboardSensor["handleKeyDown"]>) {
    const [event] = args;
    if (event.isComposing || event.keyCode === 229 || (event.repeat && event.key === " ")) return;
    super.handleKeyDown(...args);
  }
}

export const sensors = [
  PointerSensor.configure({ activationConstraints: [] }),
  { ...KeyboardSensor.configure({
    preventActivation: event => event.isComposing || event.keyCode === 229 || event.repeat,
    keyboardCodes: {
      start: ["Space"], end: ["Space"], cancel: ["Escape", "Tab"],
      up: ["ArrowUp"], down: ["ArrowDown"], left: ["ArrowLeft"], right: ["ArrowRight"],
    },
  }), plugin: HandleKeyboard },
];

export function bindLifetime(manager: DragDropManager, event?: Event) {
  const signal = manager.dragOperation.controller!.signal;
  const cancel = () => manager.actions.stop({ canceled: true });
  window.addEventListener("blur", cancel, { signal });
  if (!(event instanceof PointerEvent)) return;
  const { body } = document;
  const { pointerId } = event;
  body.addEventListener("lostpointercapture", lost => {
    if (lost.pointerId === pointerId) cancel();
  }, { signal });
  // Escape, prop changes and unmount can all precede the native pointerup.
  signal.addEventListener("abort", () => {
    for (const sensor of manager.sensors) {
      if (sensor instanceof PointerSensor) sensor.destroy();
    }
    if (body.hasPointerCapture(pointerId)) body.releasePointerCapture(pointerId);
  }, { once: true });
}
