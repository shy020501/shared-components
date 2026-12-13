import { useLayoutEffect, useRef, type PointerEvent, type ReactNode } from "react";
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

export function Stepper(props: StepperProps) {
  const { steps, renderStep, renderLabel, orientation = "horizontal", className = "" } = props;
  if (typeof renderStep !== "function" || typeof className !== "string" ||
      (renderLabel !== undefined && typeof renderLabel !== "function") ||
      (orientation !== "horizontal" && orientation !== "vertical")) {
    throw new TypeError("Invalid Stepper display options");
  }
  const { state, failure } = useController(props);
  const { currentId, pending, finished, completedIds, progress, error } = state;
  const current = steps.findIndex(step => step.id === currentId);
  const root = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const previous = useRef({ currentId, finished, pending });

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { currentId, finished, pending };
    if (finished && document.activeElement !== document.body &&
        !root.current?.contains(document.activeElement)) return;
    if (failure) alert.current?.focus();
    else if (before.currentId !== currentId || before.finished !== finished ||
             (before.pending && !pending && document.activeElement === document.body)) {
      heading.current?.focus();
    }
  }, [currentId, finished, pending, failure]);

  const locked = pending || finished;
  const count = completedIds.length;
  return (
    <section ref={root} className={`sc-stepper ${className}`.trim()} data-orientation={orientation} aria-label="단계 진행">
      <ol className="sc-stepper-list">
        {steps.map((step, i) => {
          const active = step.id === currentId;
          const passed = i < count;
          return (
            <li key={step.id}>
              <button type="button" disabled={locked || active}
                onPointerDown={keepFocus}
                aria-current={active ? "step" : undefined}
                aria-label={`${i + 1}. ${step.label}${passed ? " 완료" : ""}`}
                onClick={() => void state.goTo(step.id)}>
                {passed ? "✓ " : `${i + 1}. `}
                {renderLabel ? renderLabel(step, active, passed) : step.label}
              </button>
            </li>
          );
        })}
      </ol>
      <div className="sc-stepper-body">
        <progress aria-label="진행률" max={100} value={progress} />
        <div role="status">
          {count}/{steps.length}단계 통과
          {pending ? " · 검증 중" : finished ? " · 완료 통지됨" : ""}
        </div>
        <h2 tabIndex={-1} ref={heading}>
          {current < 0 ? "단계가 없습니다" : `${current + 1}. ${steps[current].label}`}
        </h2>
        {error && <p ref={alert} role="alert" tabIndex={-1}>{error}</p>}
        {currentId !== null && <div key={currentId}>{renderStep(currentId)}</div>}
        <div className="sc-stepper-actions">
          <button type="button" disabled={locked || current <= 0}
            onPointerDown={keepFocus}
            onClick={() => void state.back()}>이전</button>
          <button type="button" disabled={locked || current < 0}
            onPointerDown={keepFocus}
            onClick={() => void state.next()}>{current >= 0 && current === steps.length - 1 ? "완료" : "다음"}</button>
        </div>
      </div>
    </section>
  );
}
