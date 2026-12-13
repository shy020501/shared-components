import { StrictMode } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import {
  useFileUpload, type UploadContext, type UploadOptions, type UploadResult,
} from "@shared-components/file-upload";

afterEach(cleanup);
const file = (name: string, body = "x", type = "text/plain") =>
  new File([body], name, { lastModified: 1, type });

function setup(options: Partial<UploadOptions<number>> = {}) {
  const events: UploadResult<number>[] = [];
  const rejected: { file: File; code: string }[] = [];
  const jobs: (UploadContext & {
    file: File; resolve: (value: number) => void; reject: () => void;
  })[] = [];
  const props: UploadOptions<number> = {
    upload: (file, context) => new Promise((resolve, reject) => {
      jobs.push({ ...context, file, resolve, reject });
    }),
    onResult: event => { events.push(event); },
    onReject: event => { rejected.push(event); },
    ...options,
  };
  const { result, unmount, rerender } = renderHook(
    (config: UploadOptions<number>) => useFileUpload(config),
    { initialProps: props, wrapper: StrictMode },
  );
  return { jobs, events, rejected, result, unmount, props, rerender, ...result.current };
}

test("single checks before replace, rejects remaining candidates, holds slot until settlement", async () => {
  const { jobs, events, rejected, add, result } = setup({
    concurrency: 1, maxFiles: 50, maxBytes: 1, accept: ".txt",
    validate: f => f.name === "bad.txt" ? "policy" : null,
  });
  const a = file("a.txt");
  const b = file("b.txt");
  act(() => add([a]));
  act(() => jobs[0].report(30));
  for (const bad of [file("a.txt"), file("a.png"), file("big.txt", "ab"), file("bad.txt")]) {
    act(() => add([bad, b]));
    expect(result.current.items[0]).toMatchObject({ file: a, progress: 30, status: "uploading" });
    expect(jobs[0].signal.aborted).toBe(false);
  }
  expect(rejected.map(e => e.code)).toEqual([
    "duplicate", "count", "type", "count", "size", "count", "policy", "count",
  ]);
  expect(events).toEqual([]);
  act(() => add([b]));
  expect(jobs[0].signal.aborted).toBe(true);
  expect(result.current.items[0]).toMatchObject({ status: "queued", attempt: 1 });
  expect(jobs).toHaveLength(1);
  expect(events).toEqual([{ id: jobs[0].id, attempt: 1, status: "cancelled", reason: "replace" }]);
  await act(async () => jobs[0].resolve(5));
  expect(jobs[1].file).toBe(b);
  expect(jobs[1].id).not.toBe(jobs[0].id);
  await act(async () => jobs[1].resolve(6));
  act(() => add([a]));
  expect(events).toHaveLength(2);
  expect(events[1]).toMatchObject({ status: "success", value: 6 });
});

test("default replacement can finish before ignored abort", async () => {
  const { jobs, events, add, result } = setup();
  act(() => { add([file("a")]); add([file("b")]); });
  await act(async () => jobs[1].resolve(2));
  await act(async () => { jobs[0].report(1); jobs[0].reject(); });
  expect(events.map(e => e.status)).toEqual(["cancelled", "success"]);
  expect(result.current.items[0]).toMatchObject({ status: "success", value: 2, progress: 100 });
});

test("multi defaults, FIFO retry tail, all retained outcomes count until removal", async () => {
  const { jobs, events, rejected, result, add, cancel, remove, retry } = setup({ multiple: true });
  act(() => add(Array.from({ length: 11 }, (_, i) => file(String(i)))));
  expect(result.current.items).toHaveLength(10);
  expect(jobs.map(j => j.file.name)).toEqual(["0", "1"]);
  const [a, b, c, d] = result.current.items;
  act(() => { cancel(c.id); cancel(c.id); retry(c.id); retry(c.id); remove(d.id); remove(d.id); });
  expect(events.map(e => e.status === "cancelled" && e.reason)).toEqual(["cancel", "remove"]);
  await act(async () => { jobs[1].reject(); jobs[0].resolve(0); });
  act(() => { cancel(a.id); retry(a.id); cancel(b.id); add([file("new"), file("full")]); });
  expect(rejected.map(e => e.code)).toEqual(["count", "count"]);
  for (let i = 2; i < 10; i++) await act(async () => jobs[i].resolve(i));
  expect(jobs.map(j => j.file.name)).toEqual(["0", "1", "4", "5", "6", "7", "8", "9", "2", "new"]);
  expect(jobs[8].attempt).toBe(2);
  expect(events).toHaveLength(12);
});

test("logical cancel is immediate, retry ignores old progress and double resolution", async () => {
  const { jobs, events, result, add, cancel, retry } = setup({ concurrency: 1 });
  const source = file("a");
  act(() => add([source]));
  const first = jobs[0];
  expect(first.file).toBe(source);
  for (const value of [0, 23.75, 100, null, 40]) {
    act(() => first.report(value));
    expect(result.current.items[0]).toMatchObject({ progress: value, status: "uploading" });
  }
  for (const bad of [NaN, Infinity, -0.1, 101, "1" as unknown as number]) {
    act(() => first.report(bad));
    expect(result.current.items[0].progress).toBe(40);
  }
  first.signal.addEventListener("abort", () => first.report(99), { once: true });
  act(() => { cancel(first.id); cancel(first.id); retry(first.id); retry(first.id); });
  expect(first.signal.aborted).toBe(true);
  expect(jobs).toHaveLength(1);
  expect(result.current.items[0]).toMatchObject({ attempt: 2, progress: null, status: "queued" });
  await act(async () => { first.resolve(1); first.reject(); });
  expect(jobs[1].file).toBe(source);
  expect(jobs[1].signal).not.toBe(first.signal);
  act(() => { jobs[1].report(70); first.report(1); });
  expect(result.current.items[0].progress).toBe(70);
  await act(async () => { jobs[1].reject(); jobs[1].resolve(1); });
  expect(events[1]).toMatchObject({ status: "failed", code: "upload", attempt: 2 });
  act(() => retry(first.id));
  await act(async () => { jobs[1].report(11); jobs[2].resolve(3); jobs[2].resolve(4); });
  expect(events).toHaveLength(3);
  expect(result.current.items[0]).toMatchObject({ status: "success", attempt: 3, value: 3 });
});

test("unmount clears queued work, removed jobs hold slots but cannot notify again", async () => {
  for (let i = 0; i < 5; i++) {
    const { jobs, events, result, add, remove, unmount } = setup({ multiple: true, concurrency: 1 });
    act(() => add([file("a"), file("b"), file("c")]));
    act(() => remove(jobs[0].id));
    expect(jobs[0].signal.aborted).toBe(true);
    expect(result.current.items.map(row => row.file.name)).toEqual(["b", "c"]);
    expect(jobs).toHaveLength(1);
    await act(async () => jobs[0].reject());
    unmount();
    expect(jobs[1].signal.aborted).toBe(true);
    add([file("d")]);
    jobs[1].report(50);
    jobs[1].resolve(1);
    await Promise.resolve();
    expect(events).toHaveLength(1);
    expect(jobs).toHaveLength(2);
  }
});

test("explicit policy handles exact bounds, MIME, wildcard, extension and injected duplicate", () => {
  const { add, rejected, result } = setup({
    multiple: true, accept: " .tar.GZ, text/plain, image/*", maxBytes: 0,
    isDuplicate: (a, b) => a.name.toLowerCase() === b.name.toLowerCase(),
  });
  act(() => add([file("a", ""), file("A", ""), file("B", "", "image/png"),
    file("c.TAR.gz", "", ""), file("d", "", ""), file("e")]));
  expect(result.current.items.map(row => row.file.name)).toEqual(["a", "B", "c.TAR.gz"]);
  expect(rejected.map(e => e.code)).toEqual(["duplicate", "type", "size"]);
});

test("same metadata except modification time is distinct, duplicate policy can allow repeats", () => {
  const { result, add, rejected, props, rerender } = setup({ multiple: true });
  const a = file("a");
  act(() => add([a, file("a"), file("a", "xx"), new File(["x"], "a", { lastModified: 9 })]));
  expect(rejected).toHaveLength(1);
  rerender({ ...props, isDuplicate: () => false });
  act(() => add([a]));
  expect(result.current.items).toHaveLength(4);
});

test("callback failures stay local and do not leak exception text or block subsequent work", async () => {
  const fail = () => { throw Error("secret"); };
  const onResult = vi.fn(fail);
  const { result, add, props, rerender } = setup({
    multiple: true, upload: fail, onResult, onReject: fail, concurrency: 1,
    validate: f => f.name === "bad" ? fail() : null,
  });
  await act(async () => add([file("bad"), file("a"), file("b")]));
  expect(result.current.rejections).toMatchObject([{ name: "bad", code: "validation" }]);
  expect(onResult).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(onResult.mock.calls)).not.toContain("secret");
  rerender({ ...props, isDuplicate: fail });
  act(() => add([file("c")]));
  expect(result.current.rejections[0].code).toBe("validation");
  expect(result.current.items).toHaveLength(2);
});

test("changing concurrency never aborts existing work and new starts use current transport", async () => {
  const { jobs, props, add, rerender, result } = setup({ multiple: true, concurrency: 1 });
  act(() => add([file("a"), file("b"), file("c")]));
  rerender({ ...props, concurrency: 2 });
  expect(jobs).toHaveLength(2);
  const upload = vi.fn(async () => 42);
  rerender({ ...props, upload });
  await act(async () => jobs[0].resolve(1));
  expect(upload).not.toHaveBeenCalled();
  expect(jobs[1].signal.aborted).toBe(false);
  await act(async () => jobs[1].resolve(2));
  expect(result.current.items[2]).toMatchObject({ status: "success", value: 42 });
});

test.each([
  ["maxBytes", -1], ["maxBytes", 1.1], ["maxBytes", 2 ** 53], ["maxFiles", 0],
  ["maxFiles", null], ["multiple", 1], ["concurrency", 0], ["concurrency", Infinity],
  ["concurrency", "1"], ["concurrency", 1.2], ["accept", ""], ["accept", "image/*,"],
  ["accept", "txt"], ["accept", 42], ["upload", null], ["validate", false],
  ["isDuplicate", false], ["onResult", 1], ["onReject", ""],
])("rejects invalid %s before work (%s)", (key, value) => {
  const upload = vi.fn(async () => 1);
  expect(() => setup({ upload, [key]: value })).toThrow(String(key));
  expect(upload).not.toHaveBeenCalled();
});

test("reentrant replacement cannot leave two single items or lose a cancellation", () => {
  const onResult = vi.fn((e: UploadResult<number>) => {
    if (e.id === "1") add([file("c")]);
  });
  const { result, add } = setup({ onResult });
  act(() => { add([file("a")]); add([file("b")]); });
  expect(result.current.items.map(item => item.file.name)).toEqual(["c"]);
  expect(onResult).toHaveBeenCalledTimes(2);
});

test("non-file batches never partially start, non-promises cannot report success", async () => {
  const { result, add, events } = setup({ multiple: true, upload: () => 1 as unknown as Promise<number> });
  expect(() => add([file("a"), {} as File])).toThrow();
  expect(result.current.items).toHaveLength(0);
  await act(async () => add([file("b")]));
  expect(events[0]).toMatchObject({ status: "failed", code: "upload" });
});

test("multi to single defers replacement until approval and cancels queued attempts too", async () => {
  const { result, props, rerender, events, jobs, add } = setup({ multiple: true, concurrency: 1 });
  act(() => add([file("a"), file("b"), file("c")]));
  rerender({ ...props, multiple: false });
  act(() => add([file("a")]));
  expect(result.current.items).toHaveLength(3);
  act(() => add([file("d")]));
  expect(events.map(e => e.status === "cancelled" && e.reason)).toEqual(["replace", "replace", "replace"]);
  expect(jobs).toHaveLength(1);
  await act(async () => jobs[0].reject());
  expect(jobs[1].file.name).toBe("d");
});

test("overlapping retries isolate stale failure and progress by attempt", async () => {
  const { jobs, add, cancel, retry, events, result } = setup();
  act(() => add([file("old")]));
  const { id } = jobs[0];
  act(() => { cancel(id); retry(id); jobs[1].report(60); jobs[0].report(99); });
  expect(result.current.items[0].progress).toBe(60);
  await act(async () => jobs[1].resolve(8));
  await act(async () => jobs[0].reject());
  expect(result.current.items[0]).toMatchObject({ attempt: 2, status: "success", value: 8 });
  expect(events.map(e => e.status)).toEqual(["cancelled", "success"]);
});
