import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { policy, rejection } from "./policy";
import type { UploadItem, UploadOptions, UploadQueue, UploadResult } from "./types";

type Attempt = { id: string; attempt: number; controller: AbortController };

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
  private batches: File[][] = [];
  private nextId = 0;
  private items: UploadItem<R>[] = [];
  private rejections: { name: string; code: string }[] = [];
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
    this.listener?.();
  }

  configure(options: ReturnType<typeof policy<R>>) {
    this.options = options;
    this.pump();
  }

  dispose = () => {
    this.options = undefined;
    this.batches = [];
    this.pending = [];
    this.items = [];
    this.rejections = [];
    this.snapshot = { items: this.items, rejections: this.rejections };
    const previous = this.running;
    this.running = new Set();
    for (const job of previous) job.controller.abort();
  };

  add = (files: Iterable<File>) => {
    if (!this.options) return;
    const batch = [...files];
    for (const file of batch) {
      // Use the native getter so files from another window are also accepted.
      Reflect.get(File.prototype, "name", file);
    }
    // A replacement observer may synchronously submit another selection.
    this.batches.push(batch);
    if (this.batches.length > 1) return;
    while (this.batches.length) {
      try {
        this.admit(this.batches[0]!);
      } finally {
        this.batches.shift();
      }
    }
  };

  private admit(files: File[]) {
    const options = this.options;
    if (!options) return;
    const rejected = [];
    let first = true;
    for (const file of files) {
      if (!this.options) return;
      const full = options.multiple ? this.items.length >= options.maxFiles : !first;
      first = false;
      const code = full ? "count" : rejection(file, this.items, options);
      if (code !== null) {
        rejected.push({ name: file.name, code });
        notify(options.onReject, { file, code });
        continue;
      }
      if (!options.multiple) {
        for (const row of this.items) this.stop(row.id, "replace");
      }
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

  private stop(id: string, reason: "cancel" | "remove" | "replace") {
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
      if (job.id === id && job.attempt === row.attempt) job.controller.abort();
    }
    notify(this.options?.onResult, event);
  }

  cancel = (id: string) => this.stop(id, "cancel");
  remove = (id: string) => this.stop(id, "remove");
  retry = (id: string) => {
    const row = this.items.find(item => item.id === id);
    if (!row || (row.status !== "failed" && row.status !== "cancelled")) return;
    this.pending.push(id);
    this.set({ id, file: row.file, attempt: row.attempt + 1, progress: null, status: "queued" });
    this.pump();
  };

  private pump() {
    while (this.options && this.pending.length && this.running.size < this.options.concurrency) {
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
        notify(this.options?.onResult, event);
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
  useLayoutEffect(() => queue.configure(config));
  useLayoutEffect(() => queue.dispose, [queue]);
  const state = useSyncExternalStore(queue.subscribe, queue.read);
  return {
    ...state,
    add: queue.add, cancel: queue.cancel, remove: queue.remove, retry: queue.retry,
    inputProps: {
      type: "file", multiple: config.multiple,
      ...(config.accept === undefined ? {} : { accept: config.accept }),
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
      onDragOver(event) { event.preventDefault(); },
      onDrop(event) {
        event.preventDefault();
        queue.add(event.dataTransfer.files);
      },
    },
  };
}
