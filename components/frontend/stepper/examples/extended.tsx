import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Stepper, useStepper, type StepperProps } from "@shared-components/stepper";

function keepFocus(event: PointerEvent<HTMLButtonElement>) {
  if (event.currentTarget.disabled) event.preventDefault();
}

function DirectView(props: StepperProps) {
  const w = useStepper(props);
  const title = useRef<HTMLHeadingElement>(null);
  const error = useRef<HTMLParagraphElement>(null);
  const previous = useRef({ id: w.currentId, error: w.error });
  useLayoutEffect(() => {
    const doc = title.current?.ownerDocument;
    if (w.error) error.current?.focus();
    else if (previous.current.id !== w.currentId || w.finished ||
             (previous.current.error && !w.pending && doc && doc.activeElement === doc.body)) {
      title.current?.focus();
    }
    previous.current = { id: w.currentId, error: w.error };
  }, [w.currentId, w.error, w.pending, w.finished]);

  const index = props.steps.findIndex(step => step.id === w.currentId);
  const locked = w.pending || w.finished;
  return (
    <article className="direct-application">
      <style>{".direct-application [tabindex='-1']:focus { outline: 2px solid currentColor }"}</style>
      <progress aria-label="진행률" value={w.progress} max={100} />
      <div role="status">
        {w.completedIds.length}/{props.steps.length}단계 통과
        {w.pending ? " · 검증 중" : w.finished ? " · 완료 통지됨" : ""}
      </div>
      <nav aria-label="단계 이동" style={{ display: "grid", gap: 8 }}>
        {props.steps.map(({ id, label }, i) => (
          <button type="button" key={id} disabled={locked || i === index}
            onPointerDown={keepFocus}
            aria-current={i === index ? "step" : undefined} onClick={() => void w.goTo(id)}>
            {i + 1}. {label}{w.completedIds.includes(id) && " 완료"}
          </button>
        ))}
      </nav>
      <h2 tabIndex={-1} ref={title}>{index + 1}. {props.steps[index].label}</h2>
      {w.error && <p role="alert" ref={error} tabIndex={-1}>{w.error}</p>}
      <div key={w.currentId}>{w.currentId && props.renderStep(w.currentId)}</div>
      <button type="button" disabled={locked || index === 0}
        onPointerDown={keepFocus} onClick={() => void w.back()}>이전</button>
      <button type="button" disabled={locked}
        onPointerDown={keepFocus}
        onClick={() => void w.next()}>
        {index === props.steps.length - 1 ? "완료" : "다음"}
      </button>
    </article>
  );
}

export function Application({ direct = false }) {
  const [name, setName] = useState("");
  const [extra, setExtra] = useState(false);
  const [completed, setCompleted] = useState(0);
  const options: StepperProps = {
    steps: [
      { id: "name", label: "신청인", revision: name,
        validate: async signal => !signal.aborted && !!name.trim() },
      ...(extra ? [{ id: "terms", label: "약관" }] : []),
      { id: "review", label: "확인" },
    ],
    renderStep: id => id === "name"
      ? <label>신청인 이름 <input style={{ maxWidth: "90%" }} value={name}
          onChange={event => setName(event.target.value)} /></label>
      : id === "terms" ? "신청 조건을 확인하세요." : <strong>{name}</strong>,
    onComplete: () => setCompleted(n => n + 1),
  };
  return (
    <main>
      <h1>신청서</h1>
      <label><input type="checkbox" checked={extra} disabled={!!completed}
        onChange={event => setExtra(event.target.checked)} />약관 추가</label>
      {direct ? <DirectView {...options} /> :
        <Stepper {...options} className="application" orientation="vertical"
          renderLabel={(step, current, passed) =>
            <strong style={{ textDecoration: current ? "underline" : "none", fontWeight: passed ? 500 : 700 }}>
              {step.label}
            </strong>} />}
      <p>완료 횟수 {completed}</p>
    </main>
  );
}

export async function verify() {
  const root = createRoot(document.getElementById("root")!);
  const direct = location.search === "?direct";
  flushSync(() => root.render(<Application direct={direct} />));
  if (document.querySelector('[aria-current="step"]')?.textContent?.includes("신청인") !== true ||
      !document.querySelector(direct ? "nav" : ".application strong")) throw Error("Application");
}
