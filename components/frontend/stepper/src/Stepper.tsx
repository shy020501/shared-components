import { useId, useLayoutEffect, useRef, type PointerEvent, type ReactNode } from "react";
import { useController, type StepperOptions, type StepperStep } from "./useStepper";
import "./stepper.css";

export interface StepperProps extends StepperOptions {
  renderStep: (id: string) => ReactNode;
  orientation?: "horizontal" | "vertical";
  className?: string;
  renderLabel?: (step: StepperStep, current: boolean, completed: boolean) => ReactNode;
}

// A second press on a now disabled control must not blur the new heading.
function keepFocus(event: PointerEvent<HTMLButtonElement>) {
  if (event.currentTarget.disabled) event.preventDefault();
}

// Active elements are local to each document and shadow root. A host can
// focus its result either beside the wizard or outside the containing frame.
function focusOutside(root: HTMLElement) {
  let boundary: Element | null = root;
  while (boundary) {
    const scope: Document | ShadowRoot = boundary.getRootNode() as Document | ShadowRoot;
    const active = scope.activeElement;
    if (active && active !== boundary.ownerDocument.body && !boundary.contains(active)) return true;
    boundary = "host" in scope ? scope.host : scope.defaultView?.frameElement ?? null;
  }
  return false;
}

export function Stepper(props: StepperProps) {
  const { steps, renderStep, renderLabel, orientation = "horizontal", className = "" } = props;
  if (typeof renderStep !== "function" || typeof className !== "string" ||
      (renderLabel !== undefined && typeof renderLabel !== "function") ||
      (orientation !== "horizontal" && orientation !== "vertical")) {
    throw new TypeError("Invalid Stepper display options");
  }
  const { state, messages, failure } = useController(props);
  const { currentId, pending, finished, completedIds, progress, error } = state;
  const current = steps.findIndex(step => step.id === currentId);
  const prefix = useId();
  const root = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const previous = useRef({ currentId, finished, pending, failure });

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { currentId, finished, pending, failure };
    const element = root.current;
    if (!element) return;
    const scope = element.getRootNode() as Document | ShadowRoot;
    const active = scope.activeElement;
    const unfocused = !active || active === element.ownerDocument.body;
    if (finished && focusOutside(element)) return;
    if (failure) alert.current?.focus();
    else if (before.currentId !== currentId || before.finished !== finished ||
             ((before.pending || before.failure) && !pending && unfocused && !focusOutside(element))) {
      heading.current?.focus();
    }
  }, [currentId, finished, pending, failure]);

  const locked = pending || finished;
  const count = completedIds.length;
  return (
    <section ref={root} className={`sc-stepper ${className}`.trim()} data-orientation={orientation} aria-label={messages.region}>
      <ol className="sc-stepper-list">
        {steps.map((step, i) => {
          const name = `${prefix}-${i}`;
          const active = step.id === currentId;
          const passed = i < count;
          return (
            <li key={step.id}>
              <button type="button" disabled={locked || active}
                onPointerDown={keepFocus}
                aria-labelledby={`${name}-number ${name}-label${passed ? " " + name + "-status" : ""}`}
                aria-current={active ? "step" : undefined}
                onClick={() => void state.goTo(step.id)}>
                {passed && <span aria-hidden="true">✓ </span>}
                <span id={name + "-number"} hidden={passed}>{`${i + 1}.`}</span>{" "}
                <span id={name + "-label"}>{renderLabel?.(step, active, passed) ?? step.label}</span>
                {passed && <span id={name + "-status"} hidden>{messages.completed}</span>}
              </button>
            </li>
          );
        })}
      </ol>
      <div className="sc-stepper-body">
        <progress aria-label={messages.progress} max={100} value={progress} />
        <div role="status">
          {count}/{steps.length}{messages.passed}
          {pending ? " · " + messages.pending : finished ? " · " + messages.finished : ""}
        </div>
        <h2 tabIndex={-1} ref={heading}>
          {current < 0 ? messages.empty : `${current + 1}. ${steps[current].label}`}
        </h2>
        {error && <p ref={alert} role="alert" tabIndex={-1}>{error}</p>}
        {currentId !== null && <div key={currentId}>{renderStep(currentId)}</div>}
        <div className="sc-stepper-actions">
          <button type="button" disabled={locked || current <= 0}
            onPointerDown={keepFocus}
            onClick={() => void state.back()}>{messages.back}</button>
          <button type="button" disabled={locked || current < 0}
            onPointerDown={keepFocus}
            onClick={() => void state.next()}>{current >= 0 && current === steps.length - 1 ? messages.finish : messages.next}</button>
        </div>
      </div>
    </section>
  );
}
