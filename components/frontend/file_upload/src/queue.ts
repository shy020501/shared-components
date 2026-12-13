import { useEffect, useInsertionEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { policy, rejection, sameMetadata } from "./policy";
import type { UploadItem, UploadOptions, UploadQueue, UploadResult } from "./types";

type Attempt = { id: string; attempt: number; controller: AbortController };

// The default abort reason can capture the cleanup stack, including saved rows.
// Create it outside React so a retained signal cannot keep those files alive.
const abortReason = Object.freeze(new DOMException("Upload cancelled", "AbortError"));

// A retained progress callback should not keep the queue alive after settlement.
function reporter(update: (n: number | null) => void) {
  let current: typeof update | undefined = update;
  return {
    report: (n: number | null) => current?.(n),
    detach: () => { current = undefined; },
  };
}

function notify<T>(callback: ((event: T) => void) | undefined, event: T) {
  try {
    callback?.(event);
  } catch {
    // Observers cannot change an already committed outcome or stall the queue.
  }
}

class Queue<R> {
  private options: ReturnType<typeof policy<R>> | undefined;
  private visible = false;
  private detached = false;
  private deferred: UploadResult<R>[] = [];
  private batches: File[][] = [];
  private waiting = false;
  private layoutStart: number | undefined;
  private replay: { previous: File[][]; metadata: boolean } | undefined;
  private nextId = 0;
  private nextRejection = 0;
  private replacing = false;
  private items: UploadItem<R>[] = [];
  private rejections: UploadQueue<R>["rejections"] = [];
  private pending: string[] = [];
  // Cancelled promises still occupy slots, even after removal or retry.
  private running = new Set<Attempt>();
  private listener: (() => void) | undefined;
  private snapshot = { items: this.items, rejections: this.rejections };

  subscribe = (fn: () => void) => {
    this.listener = fn;
    return () => { this.listener = undefined; };
  };
  read = () => this.snapshot;

  private publish() {
    this.snapshot = { items: this.items, rejections: this.rejections };
    if (this.visible) this.listener?.();
  }

  configure(options: ReturnType<typeof policy<R>>) {
    // Insertion effects run for a new render, not for StrictMode effect replay.
    this.layoutStart = undefined;
    this.replay = undefined;
    if (!this.detached) this.options = options;
  }

  show(options: ReturnType<typeof policy<R>>) {
    const reconnect = !this.visible;
    this.detached = false;
    this.options = options;
    this.visible = true;
    // Publish the pending commit even if the host is reused on the next reveal.
    // The store subscription will refresh it after any StrictMode effect replay.
    if (reconnect && this.waiting) {
      this.layoutStart ??= this.batches.length;
      this.publish();
    } else if (reconnect) {
      this.listener?.();
    }
    while (this.visible && this.deferred.length) {
      notify(this.options.onResult, this.deferred.shift()!);
    }
    this.pump();
  }

  hide = () => { this.visible = false; };

  connected() {
    this.replay = undefined;
  }

  // React owns the saved rows. A retained method or a transport ignoring abort
  // must not keep them alive after the owning component has gone away.
  detach() {
    this.visible = false;
    if (this.waiting && this.layoutStart !== undefined) {
      this.replay = { previous: this.batches.slice(this.layoutStart), metadata: !this.options?.isDuplicate };
    }
    this.detached = true;
    this.options = undefined;
    const { pending, rejections, deferred } = this;
    const items = this.items.map(row => {
      if (row.status !== "uploading") return row;
      const event = { id: row.id, attempt: row.attempt, status: "cancelled", reason: "cancel" } as const;
      deferred.push(event);
      return { ...row, ...event };
    });
    if (!this.waiting) this.batches = [];
    this.pending = [];
    this.items = [];
    this.rejections = [];
    this.deferred = [];
    this.publish();
    // Keep only execution slots until their individual promises settle.
    for (const job of this.running) job.controller.abort(abortReason);
    return () => {
      this.items = items;
      this.pending = pending;
      this.rejections = rejections;
      this.deferred = deferred;
      this.publish();
    };
  }

  private result(event: UploadResult<R>) {
    if (this.visible) notify(this.options?.onResult, event);
    else if (!this.detached) this.deferred.push(event);
  }

  add = (files: Iterable<File>) => {
    const batch = [...files];
    for (const file of batch) {
      // Use the native getter so files from another window are also accepted.
      Reflect.get(File.prototype, "name", file);
    }
    // Consume only matching batches, once each. One-shot effects need not replay.
    const replay = this.replay;
    if (replay) {
      const match = replay.previous.findIndex(previous => previous.length === batch.length &&
        previous.every((f, i) => f === batch[i] || (replay.metadata && sameMetadata(f, batch[i]!))));
      if (match !== -1) {
        replay.previous.splice(match, 1);
        return;
      }
    }
    // One FIFO covers child and parent effects, as well as observer re-entry.
    const batches = this.batches;
    if (!this.visible) this.layoutStart ??= batches.length;
    batches.push(batch);
    if (batches.length > 1) return;
    if (this.visible) {
      this.drain(batches);
      return;
    }
    // Child layout effects can precede the owner's initial or reconnect setup.
    // The owner must commit before this turn ends, or the additions expire.
    this.waiting = true;
    queueMicrotask(() => {
      this.waiting = false;
      this.layoutStart = undefined;
      this.replay = undefined;
      this.drain(batches);
    });
  };

  private drain(batches: File[][]) {
    try {
      for (const batch of batches) {
        if (!this.visible || this.batches !== batches) break;
        this.admit(batch);
      }
    } finally {
      batches.length = 0;
    }
  }

  private admit(files: File[]) {
    const options = this.options;
    if (!options) return;
    const rejected = [];
    let first = true;
    for (const file of files) {
      if (!this.options) return;
      const full = options.multiple ? this.items.length >= options.maxFiles : !first;
      first = false;
      const issue = full ? { code: "count", source: "builtin" } as const
        : rejection(file, this.items, options);
      if (issue) {
        rejected.push({ id: String(++this.nextRejection), name: file.name, ...issue });
        notify(options.onReject, { file, code: issue.code });
        continue;
      }
      if (!options.multiple && this.items.length) this.replace();
      if (!this.options) return;
      const id = String(++this.nextId);
      this.items = [...this.items, { file, id, attempt: 1, progress: null, status: "queued" }];
      this.pending.push(id);
      this.pump();
    }
    if (!this.options) return;
    this.rejections = rejected;
    this.publish();
  }

  private set(row: UploadItem<R>) {
    this.items = this.items.map(item => item.id === row.id ? row : item);
    this.publish();
  }

  private replace() {
    // Invalidate the whole batch before abort listeners or observers can re-enter.
    this.replacing = true;
    this.pending = [];
    const events: UploadResult<R>[] = [];
    this.items = this.items.map(row => {
      if (row.status !== "queued" && row.status !== "uploading") return row;
      const event = { id: row.id, attempt: row.attempt, status: "cancelled", reason: "replace" } as const;
      events.push(event);
      return { ...row, ...event };
    });
    try {
      this.publish();
      for (const job of this.running) job.controller.abort(abortReason);
      for (const event of events) this.result(event);
    } finally {
      this.items = [];
      this.replacing = false;
    }
  }

  private stop(id: string, reason: "cancel" | "remove") {
    if (!this.visible || this.replacing) return;
    const row = this.items.find(item => item.id === id);
    if (!row) return;
    const open = row.status === "queued" || row.status === "uploading";
    if (!open && reason === "cancel") return;
    this.pending = this.pending.filter(key => key !== id);
    const event = { id, attempt: row.attempt, status: "cancelled", reason } as const;
    if (reason === "cancel") {
      this.set({ ...event, file: row.file, progress: row.progress });
    } else {
      this.items = this.items.filter(item => item.id !== id);
      this.publish();
    }
    if (!open) return;
    for (const job of this.running) {
      if (job.id === id && job.attempt === row.attempt) job.controller.abort(abortReason);
    }
    this.result(event);
  }

  cancel = (id: string) => this.stop(id, "cancel");
  remove = (id: string) => this.stop(id, "remove");
  retry = (id: string) => {
    if (!this.visible || this.replacing) return;
    const row = this.items.find(item => item.id === id);
    if (!row || (row.status !== "failed" && row.status !== "cancelled")) return;
    this.pending.push(id);
    this.set({ id, file: row.file, attempt: row.attempt + 1, progress: null, status: "queued" });
    this.pump();
  };

  private pump() {
    while (this.visible && this.options && this.pending.length && this.running.size < this.options.concurrency) {
      const id = this.pending.shift()!;
      const row = this.items.find(item => item.id === id)!;
      const job = { id, attempt: row.attempt, controller: new AbortController() };
      this.running.add(job);
      this.set({ ...row, status: "uploading" });
      this.start(job);
    }
  }

  private current(job: Attempt) {
    if (!this.running.has(job) || job.controller.signal.aborted) return;
    return this.items.find(row => row.id === job.id && row.attempt === job.attempt &&
      row.status === "uploading");
  }

  private start(job: Attempt) {
    const { id, attempt, controller } = job;
    const { report, detach } = reporter(progress => {
      const row = this.current(job);
      if (!row || (progress !== null &&
        (!Number.isFinite(progress) || progress < 0 || progress > 100))) return;
      this.set({ ...row, progress });
    });
    let promise: Promise<R>;
    try {
      promise = this.options!.upload(this.current(job)!.file, {
        id, attempt, signal: controller.signal, report,
      });
      if (typeof promise?.then !== "function") throw new TypeError("upload");
    } catch {
      promise = Promise.reject();
    }
    const finish = (event: UploadResult<R>) => {
      detach();
      const row = this.current(job);
      this.running.delete(job);
      if (row) {
        this.set({ ...event, file: row.file, progress: event.status === "success" ? 100 : row.progress });
        this.result(event);
      }
      this.pump();
    };
    Promise.resolve(promise).then(
      value => finish({ id, attempt, status: "success", value }),
      () => finish({ id, attempt, status: "failed", code: "upload" }),
    );
  }
}

export function useFileUpload<R>(options: UploadOptions<R>): UploadQueue<R> {
  const config = policy(options);
  const [queue] = useState(() => new Queue<R>());
  const restore = useRef<(() => void) | null>(null);
  // Commit options before child layout effects. No work or notification here.
  useInsertionEffect(() => queue.configure(config));
  useLayoutEffect(() => {
    restore.current?.();
    restore.current = null;
    queue.show(config);
  });
  useLayoutEffect(() => queue.hide, [queue]);
  useEffect(() => {
    queue.connected();
    return () => { restore.current = queue.detach(); };
  }, [queue]);
  const state = useSyncExternalStore(queue.subscribe, queue.read);
  return { ...state, ...controls(queue, config.multiple, config.accept) };
}

// Event handlers can outlive the component. Keep React's saved rows and
// callbacks out of their closure, including after a hidden tree is removed.
function controls<R>(queue: Queue<R>, multiple: boolean, accept?: string):
  Omit<UploadQueue<R>, "items" | "rejections"> {
  return {
    add: queue.add, cancel: queue.cancel, remove: queue.remove, retry: queue.retry,
    inputProps: {
      type: "file", multiple,
      ...(accept === undefined ? {} : { accept }),
      onChange(event) {
        const input = event.currentTarget;
        try {
          queue.add(input.files ?? []);
        } finally {
          input.value = "";
        }
      },
    },
    dropProps: {
      onDragOver(event) {
        if (event.dataTransfer?.types && !Array.from(event.dataTransfer.types).includes("Files")) return;
        event.preventDefault();
        event.stopPropagation();
      },
      onDrop(event) {
        if (event.defaultPrevented || !event.dataTransfer?.files?.length) return;
        event.preventDefault();
        event.stopPropagation();
        queue.add(event.dataTransfer.files);
      },
    },
  };
}
