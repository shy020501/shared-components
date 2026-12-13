// Public consumer checks run inside the additional Chrome host.
import { useLayoutEffect } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Stepper, useStepper, type StepperState, type StepperMessages } from "@shared-components/stepper";

function Advance({ fire, wizard, report }: {
  fire: boolean;
  wizard: StepperState;
  report: (result: Promise<boolean>) => void;
}) {
  useLayoutEffect(() => {
    if (fire) report(wizard.next());
  }, [fire]);
  return null;
}

async function checkCommit(mode: "revision" | "insert" | "unchanged") {
  const root = createRoot(document.getElementById("root")!);
  let wizard!: StepperState;
  let result!: Promise<boolean>;
  const calls: string[] = [];
  function Host({ phase }: { phase: number }) {
    const a = { id: "a", label: "Name", validate: () => { calls.push("old"); return true; } };
    const invalid = {
      id: mode === "insert" ? "first" : "a", label: "Check", revision: 1,
      validate: () => { calls.push("new"); return false; },
    };
    const steps = phase === 0 ? [a, { id: "b", label: "Review" }] :
      phase === 1 || mode === "unchanged" ? [a] : mode === "insert" ? [invalid, a] : [invalid];
    wizard = useStepper({ steps, onComplete: () => calls.push("complete-" + phase) });
    return <Advance fire={phase === 2} wizard={wizard} report={next => { result = next; }} />;
  }

  try {
    flushSync(() => root.render(<Host phase={0} />));
    if (!await wizard.next()) throw Error("Initial validation");
    flushSync(() => root.render(<Host phase={1} />));
    if (wizard.progress !== 100 || wizard.finished) throw Error("Unexpected completion");
    flushSync(() => root.render(<Host phase={2} />));
    const moved = await result;
    const unchanged = mode === "unchanged";
    if (moved !== unchanged || calls.join() !== (unchanged ? "old,complete-2" : "old,new")) {
      throw Error(mode + " " + calls.join());
    }
  } finally {
    root.unmount();
  }
}

const messages: StepperMessages = {
  region: "Wizard", progress: "Progress", back: "Back", next: "Next", finish: "Finish",
  completed: "done", passed: " steps passed", pending: "Checking", finished: "Completed",
  empty: "No steps", validationError: "Please check", completionError: "Cannot finish",
};

export async function verify() {
  for (const mode of ["revision", "insert", "unchanged"] as const) await checkCommit(mode);
  const frame = document.createElement("iframe");
  frame.title = "English form";
  frame.height = "500";
  document.getElementById("root")!.append(frame);
  const doc = frame.contentDocument!;
  doc.documentElement.lang = "en";
  doc.head.append(document.querySelector('link[rel="stylesheet"]')!.cloneNode());
  const root = createRoot(doc.body.appendChild(doc.createElement("main")));
  flushSync(() => root.render(
    <Stepper steps={[{ id: "start", label: "Start" }]} messages={messages}
      renderStep={() => "Ready"} onComplete={() => { throw Error("private"); }} />
  ));
}
