// Public consumer checks run inside the additional Chrome host.
import { Activity, useLayoutEffect } from "react";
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

function OnRemoval({ run }: { run: () => void }) {
  useLayoutEffect(() => run, []);
  return null;
}

async function checkCommit(mode: "revision" | "insert" | "unchanged" | "cleanup") {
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
    if (mode === "cleanup") {
      const next = wizard.next;
      return phase === 1 ? <OnRemoval run={() => { result = next(); }} /> : null;
    }
    return <Advance fire={phase === 2} wizard={wizard} report={next => { result = next; }} />;
  }

  try {
    flushSync(() => root.render(<Host phase={0} />));
    if (!await wizard.next()) throw Error("Initial validation");
    flushSync(() => root.render(<Host phase={1} />));
    if (wizard.progress !== 100 || wizard.finished) throw Error("Unexpected completion");
    flushSync(() => root.render(<Host phase={2} />));
    const moved = await result;
    if (mode === "cleanup") {
      if (moved !== false || calls.join() !== "old" || await wizard.next()) {
        throw Error("Stale cleanup request");
      }
    }
    const unchanged = mode === "unchanged";
    if (moved !== unchanged || calls.join() !== (unchanged ? "old,complete-2" : "old,new")) {
      throw Error(mode + " " + calls.join());
    }
  } finally {
    root.unmount();
  }
}

async function checkActivity() {
  const container = document.getElementById("root")!;
  const root = createRoot(container);
  const calls: string[] = [];
  let signal!: AbortSignal;
  let wizard!: StepperState;
  function Host({ revision }: { revision: number }) {
    wizard = useStepper({
      steps: [{ id: "a", label: "A", revision, validate: current => {
        calls.push("validate-" + revision);
        if (revision !== 0) return true;
        signal = current;
        return new Promise<boolean>(() => {});
      } }],
      onComplete: () => calls.push("complete"),
    });
    return <div data-revision={revision} />;
  }
  function show(visible: boolean, revision: number) {
    flushSync(() => root.render(
      <Activity mode={visible ? "visible" : "hidden"}><Host revision={revision} /></Activity>
    ));
  }
  try {
    show(true, 0);
    const next = wizard.next;
    const pending = next();
    for (const revision of [1, 2]) {
      show(false, revision);
      while (!container.querySelector(`[data-revision="${revision}"]`)) {
        await new Promise(requestAnimationFrame);
      }
      if (!signal.aborted || await pending || await next() || calls.join() !== "validate-0") {
        throw Error("Hidden request");
      }
    }
    const hidden = next();
    show(true, 3);
    if (await hidden || !await next() || calls.join() !== "validate-0,validate-3,complete") {
      throw Error("Reconnected request");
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
  for (const mode of ["revision", "insert", "unchanged", "cleanup"] as const) await checkCommit(mode);
  await checkActivity();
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
