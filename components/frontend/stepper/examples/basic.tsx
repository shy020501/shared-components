import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Stepper } from "@shared-components/stepper";

export function Setup() {
  const [name, setName] = useState("");
  const [extra, setExtra] = useState(false);
  const [completed, setCompleted] = useState(0);
  return (
    <main>
      <h1>시작 설정</h1>
      <label><input type="checkbox" checked={extra} disabled={!!completed}
        onChange={event => setExtra(event.target.checked)} />알림 설정 추가</label>
      <Stepper steps={[
        { id: "name", label: "이름", revision: name, validate: () => !!name.trim() },
        ...(extra ? [{ id: "alerts", label: "알림" }] : []),
        { id: "review", label: "확인" },
      ]} onComplete={() => setCompleted(n => n + 1)}
        renderStep={id => id === "name"
          ? <label>표시 이름 <input style={{ maxWidth: "90%" }} value={name}
              onChange={event => setName(event.target.value)} /></label>
          : id === "alerts" ? "새 소식을 화면에 표시합니다." : <strong>{name}</strong>} />
      <p>완료 횟수 {completed}</p>
    </main>
  );
}

export async function verify() {
  const root = createRoot(document.getElementById("root")!);
  flushSync(() => root.render(<Setup />));
  const button = document.querySelector<HTMLButtonElement>('button[aria-current="step"]');
  if (button?.textContent !== "1. 이름" || document.querySelector("progress")?.value !== 0) {
    throw Error("Initial step");
  }
  const next = Array.from(document.querySelectorAll("button")).find(el => el.textContent === "다음")!;
  next.click();
  const deadline = performance.now() + 3000;
  await new Promise<void>((resolve, reject) => {
    function check() {
      if (document.querySelector('[role="alert"]')) resolve();
      else if (performance.now() >= deadline) reject(Error("Missing alert"));
      else requestAnimationFrame(check);
    }
    check();
  });
  if (document.activeElement?.getAttribute("role") !== "alert") throw Error("Error focus");
  flushSync(() => root.render(<Setup key="ready" />));
}
