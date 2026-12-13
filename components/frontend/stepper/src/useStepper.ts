import { useInsertionEffect, useLayoutEffect, useRef, useState } from "react";
import { resolveMessages, type StepperMessages } from "./messages";

export interface StepperStep {
  id: string;
  label: string;
  revision?: string | number;
  validate?: (signal: AbortSignal) => boolean | Promise<boolean>;
}

export interface StepperOptions {
  steps: readonly StepperStep[];
  onComplete: () => void;
  messages?: Partial<StepperMessages>;
}

export interface StepperState {
  currentId: string | null;
  completedIds: readonly string[];
  progress: number;
  pending: boolean;
  error: string | null;
  finished: boolean;
  next(): Promise<boolean>;
  back(): Promise<boolean>;
  goTo(id: string): Promise<boolean>;
  reset(): void;
}

type Identity = Pick<StepperStep, "id" | "revision">;
interface Position {
  order: Identity[];
  passed: number;
  request: AbortController | null;
  failure: { key: "validationError" | "completionError" } | null;
  finished: boolean;
}

function identities({ steps, onComplete }: StepperOptions): Identity[] {
  if (!Array.isArray(steps) || typeof onComplete !== "function") {
    throw new TypeError("Stepper requires steps and onComplete");
  }
  const seen = new Set<string>();
  const order: Identity[] = [];
  for (const step of steps) {
    if (!step || typeof step.id !== "string" || !step.id.trim() || seen.has(step.id) ||
        typeof step.label !== "string" || !step.label.trim() ||
        (step.validate !== undefined && typeof step.validate !== "function") ||
        (step.revision !== undefined && typeof step.revision !== "string" &&
          !Number.isFinite(step.revision))) {
      throw new TypeError("Invalid step or duplicate step ID");
    }
    seen.add(step.id);
    order.push({ id: step.id, revision: step.revision ?? 0 });
  }
  return order;
}

function initial(order: Identity[]): Position {
  return { order, passed: 0, request: null, failure: null, finished: false };
}

// The first unverified step is current. A shortened list can be fully
// verified before the host has received the explicit completion event.
function index(position: Position) {
  return Math.min(position.passed, position.order.length - 1);
}

function reconcile(position: Position, order: Identity[]): Position {
  const previous = position.order;
  let same = 0;
  while (same < order.length && same < previous.length &&
         order[same].id === previous[same].id && order[same].revision === previous[same].revision) {
    same++;
  }
  if (same === order.length && same === previous.length) return position;
  return { ...initial(order), passed: Math.min(same, position.passed), finished: position.finished };
}

// Settle the movement even if the validator ignores cancellation. Its late
// rejection stays observed without retaining the entire navigation closure.
async function check(validate: StepperStep["validate"], signal: AbortSignal) {
  if (!validate) return true;
  let cancel!: () => void;
  const cancelled = new Promise<false>(resolve => { cancel = () => resolve(false); });
  signal.addEventListener("abort", cancel, { once: true });
  try {
    return await Promise.race([validate(signal), cancelled]) === true;
  } catch {
    return false;
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

export function useStepper(options: StepperOptions): StepperState {
  return useController(options).state;
}

export function useController(options: StepperOptions) {
  const messages = resolveMessages(options.messages);
  const order = identities(options);
  const [snapshot, setSnapshot] = useState(() => initial(order));
  const position = reconcile(snapshot, order);
  // Events (including retained methods and synchronous re-entry) always see
  // the latest committed configuration and lock, even before React repaints.
  const live = useRef({ options, position, mounted: false });

  function publish(next: Position) {
    live.current.position = next;
    setSnapshot(next);
  }

  // Child layout effects run before their parent's. Commit only refs here:
  // never notify React or signal host code during the insertion phase.
  const superseded = useRef<AbortController | null>(null);
  useInsertionEffect(() => {
    const session = live.current;
    const previous = session.position;
    session.options = options;
    session.position = reconcile(previous, order);
    if (session.position !== previous && previous.request) superseded.current = previous.request;
  });

  // Hidden trees still commit configuration changes. Only a connected
  // layout may start work, and pre-connection calls must never be replayed.
  useLayoutEffect(() => {
    const session = live.current;
    session.mounted = true;
    return () => {
      session.mounted = false;
      const { request } = session.position;
      if (request) {
        session.position = { ...session.position, request: null };
        request.abort();
      }
      superseded.current?.abort();
      superseded.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    // A child may already have reset or started another request this commit.
    const current = live.current.position;
    if (current !== snapshot) setSnapshot(current);
    const obsolete = superseded.current;
    superseded.current = null;
    obsolete?.abort();
  });

  function reset() {
    const { mounted, position } = live.current;
    if (!mounted) return;
    publish(initial(position.order));
    position.request?.abort();
  }

  async function move(target: number, allowFinish = false): Promise<boolean> {
    const session = live.current;
    const start = session.position;
    const current = index(start);
    const size = start.order.length;
    if (!session.mounted || start.request || start.finished || current < 0 ||
        target < 0 || target === current || (target === size && !allowFinish)) return false;

    if (target < current) {
      publish({ ...start, passed: target, failure: null });
      return true;
    }

    const request = new AbortController();
    publish({ ...start, request, failure: null });
    for (let i = start.passed; i < target; i++) {
      const valid = await check(session.options.steps[i].validate, request.signal);
      if (session.position.request !== request) return false;
      if (!valid) {
        publish({ ...start, passed: i, failure: { key: "validationError" } });
        return false;
      }
      if (i + 1 < target) publish({ ...session.position, passed: i + 1 });
    }

    // A shortened list can skip the loop. Let a child cleanup's commit
    // finish replacing the configuration before notifying the host.
    if (start.passed === target) await Promise.resolve();
    if (!session.mounted || session.position.request !== request) return false;

    const done = { ...start, passed: target, finished: target === size, failure: null };
    publish(done);
    if (done.finished) {
      try {
        session.options.onComplete();
      } catch {
        if (session.mounted && session.position === done) {
          publish({ ...done, failure: { key: "completionError" } });
        }
      }
    }
    return true;
  }

  const state: StepperState = {
    currentId: order[index(position)]?.id ?? null,
    completedIds: order.slice(0, position.passed).map(step => step.id),
    progress: order.length ? position.passed / order.length * 100 : 0,
    pending: position.request !== null,
    error: position.failure ? messages[position.failure.key] : null,
    finished: position.finished,
    next: () => move(index(live.current.position) + 1, true),
    back: () => move(index(live.current.position) - 1),
    goTo: id => move(live.current.position.order.findIndex(step => step.id === id)),
    reset,
  };
  return { state, messages, failure: position.failure };
}
