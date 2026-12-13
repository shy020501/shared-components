import { Activity, StrictMode, Suspense, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import {
  FileUpload, useFileUpload, type UploadContext, type UploadOptions, type UploadQueue,
} from "@shared-components/file-upload";

afterEach(cleanup);

function file(name: string) {
  return new File(["a"], name, { lastModified: 1 });
}

function Block({ hidden }: { hidden: boolean }) {
  if (hidden) throw new Promise(() => {});
  return null;
}

function fixture(boundary: string) {
  const jobs: (UploadContext & { name: string; resolve: (value: number) => void; reject: () => void })[] = [];
  const onResult = vi.fn();
  const onAbort = vi.fn();
  const upload: UploadOptions<number>["upload"] = (f, context) => new Promise((resolve, reject) => {
    jobs.push({ ...context, name: f.name, resolve, reject });
    context.signal.addEventListener("abort", onAbort, { once: true });
    context.report(42);
  });
  let queue!: UploadQueue<number>;
  function Host(props: UploadOptions<number>) {
    queue = useFileUpload(props);
    return <output>{queue.items.map(item => item.status).join(",")}</output>;
  }
  function view(hidden: boolean, options: Partial<UploadOptions<number>> = {}) {
    const host = <Host upload={upload} multiple concurrency={1} onResult={onResult} {...options} />;
    return boundary === "Activity"
      ? <Activity mode={hidden ? "hidden" : "visible"}>{host}</Activity>
      : <Suspense fallback="loading">{host}<Block hidden={hidden} /></Suspense>;
  }
  const { rerender, unmount } = render(view(false));
  return { jobs, onAbort, onResult, queue: () => queue, unmount,
    show: (hidden: boolean, options?: Partial<UploadOptions<number>>) => rerender(view(hidden, options)) };
}

for (const boundary of ["Activity", "Suspense"]) {
  test(boundary + " discards stale additions when no layout reconnects", async () => {
    const { queue, jobs, show, onResult } = fixture(boundary);
    const { add } = queue();
    show(true);
    await act(async () => add([file("stale")]));
    show(false);
    act(() => add([file("visible")]));
    expect(jobs.map(job => job.name)).toEqual(["visible"]);
    expect(queue().items.map(row => row.file.name)).toEqual(["visible"]);
    expect(onResult).not.toHaveBeenCalled();
  });

  test(boundary + " preserves rows and outstanding execution slots during replacement", async () => {
    const passive = boundary === "Activity";
    const { queue, jobs, show, onResult, onAbort } = fixture(boundary);
    act(() => queue().add(["a", "b", "c"].map(file)));
    await act(async () => jobs[0].resolve(1));
    show(true);
    expect(onResult).toHaveBeenCalledTimes(1);
    show(false);
    expect(queue().items.map(row => row.status)).toEqual([
      "success", passive ? "cancelled" : "uploading", "queued",
    ]);
    expect(queue().items[1].progress).toBe(42);
    expect(onAbort).toHaveBeenCalledTimes(passive ? 1 : 0);
    show(false, { multiple: false });
    act(() => queue().add([file("d")]));
    expect(jobs.map(j => j.name)).toEqual(["a", "b"]);
    expect(onResult.mock.calls.map(([e]) => e.reason ?? e.status)).toEqual(["success", passive ? "cancel" : "replace", "replace"]);
    expect(onAbort).toHaveBeenCalledTimes(1);
    expect(queue().items[0].status).toBe("queued");
    await act(async () => jobs[1].resolve(2));
    expect(jobs[2].name).toBe("d");
    show(true);
    await act(async () => { jobs[2].report(99); jobs[2].resolve(3); });
    expect(onResult).toHaveBeenCalledTimes(3);
    show(false);
    expect(queue().items[0]).toMatchObject(passive
      ? { status: "cancelled", reason: "cancel", progress: 42 }
      : { status: "success", value: 3 });
    show(true);
    show(false);
    expect(onResult).toHaveBeenCalledTimes(4);
  });

  test(boundary + " final removal while hidden aborts once and ignores late settlement", async () => {
    const { queue, jobs, show, onResult, onAbort, unmount } = fixture(boundary);
    act(() => queue().add(["a", "b"].map(file)));
    show(true);
    expect(onAbort).toHaveBeenCalledTimes(boundary === "Activity" ? 1 : 0);
    unmount();
    await Promise.resolve();
    expect(onAbort).toHaveBeenCalledTimes(1);
    await act(async () => { jobs[0].report(99); jobs[0].resolve(9); });
    expect(onResult).not.toHaveBeenCalled();
    expect(jobs).toHaveLength(1);
  });
}

test("first child layout and updated child layout use the committed policy", async () => {
  const uploads = [vi.fn(async () => 1), vi.fn(async () => 2)];
  function Child({ add, name }: { add: UploadQueue<number>["add"]; name: string }) {
    useLayoutEffect(() => add([file(name)]), [add, name]);
    return null;
  }
  function Parent({ index }: { index: number }) {
    const queue = useFileUpload({ upload: uploads[index], multiple: true });
    return <Child add={queue.add} name={String(index)} />;
  }
  const { rerender } = render(<StrictMode><Parent index={0} /></StrictMode>);
  await act(async () => {});
  rerender(<StrictMode><Parent index={1} /></StrictMode>);
  await act(async () => {});
  expect(uploads.map(fn => fn.mock.calls.length)).toEqual([1, 1]);
});

test("synchronous abort listener may update the surviving host", () => {
  const errors = vi.spyOn(console, "error");
  function Host({ show }: { show: boolean }) {
    const [count, setCount] = useState(0);
    return <><output>{count}</output>{show && <FileUpload upload={(_, { signal }) => {
      signal.addEventListener("abort", () => setCount(n => n + 1), { once: true });
      return new Promise(() => {});
    }} />}</>;
  }
  try {
    const { rerender } = render(<Host show />);
    fireEvent.change(screen.getByLabelText("파일 선택"), { target: { files: [file("a")] } });
    rerender(<Host show={false} />);
    expect(screen.getByText("1")).toBeTruthy();
    expect(errors).not.toHaveBeenCalled();
  } finally {
    errors.mockRestore();
  }
});

test("replacement retains cancelled rows for observers and guards the entire old batch", () => {
  let queue!: UploadQueue<number>;
  const starts: string[] = [];
  const observed: string[][] = [];
  const aborted: string[] = [];
  const upload: UploadOptions<number>["upload"] = (f, { signal }) => new Promise(() => {
    starts.push(f.name);
    signal.addEventListener("abort", () => {
      aborted.push(f.name);
      queue.retry("3");
      queue.remove("2");
    }, { once: true });
  });
  function Host({ multiple }: { multiple: boolean }) {
    queue = useFileUpload({ multiple, concurrency: multiple ? 2 : 3, upload, onResult(e) {
      if (e.status !== "cancelled" || e.reason !== "replace") return;
      flushSync(() => {});
      observed.push(queue.items.map(row => row.file.name + "-" + row.status));
      queue.retry("3");
      queue.cancel("2");
    } });
    return null;
  }
  const { rerender } = render(<Host multiple />);
  act(() => { queue.add(["a", "b", "c"].map(file)); queue.cancel("3"); });
  rerender(<Host multiple={false} />);
  act(() => queue.add([file("d")]));
  expect(starts).toEqual(["a", "b", "d"]);
  expect(aborted).toEqual(["a", "b"]);
  expect(observed).toEqual(Array(2).fill(["a-cancelled", "b-cancelled", "c-cancelled"]));
  expect(queue.items.map(row => row.file.name)).toEqual(["d"]);
});

test("Activity requires explicit retry, preserves FIFO and ignores stale settlement", async () => {
  const { queue, jobs, onResult, show } = fixture("Activity");
  act(() => queue().add(["a", "b"].map(file)));
  show(true);
  show(false);
  expect(onResult.mock.calls[0][0]).toEqual({
    status: "cancelled", id: jobs[0].id, attempt: 1, reason: "cancel",
  });
  act(() => { queue().retry(jobs[0].id); jobs[0].report(99); });
  expect(queue().items[0]).toMatchObject({ status: "queued", attempt: 2, progress: null });
  expect(jobs).toHaveLength(1);
  await act(async () => jobs[0].resolve(11));
  expect(jobs[1].name).toBe("b");
  await act(async () => jobs[1].resolve(12));
  expect(jobs[2]).toMatchObject({ name: "a", attempt: 2 });
  expect(onResult).toHaveBeenCalledTimes(2);
});

test("Suspense delays completion and starts the next request only with the revealed transport", async () => {
  const { queue, jobs, onResult, show } = fixture("Suspense");
  act(() => queue().add(["a", "b"].map(file)));
  show(true);
  await act(async () => jobs[0].resolve(11));
  expect(onResult).not.toHaveBeenCalled();
  expect(jobs).toHaveLength(1);
  const upload = vi.fn(async () => 12);
  await act(async () => show(false, { upload }));
  expect(upload).toHaveBeenCalledTimes(1);
  expect(onResult.mock.calls.map(([e]) => e.value)).toEqual([11, 12]);
  expect(queue().items.map(row => row.status)).toEqual(["success", "success"]);
});

test("Suspense reports a hidden failure once and discards it on actual removal", async () => {
  for (const restore of [true, false]) {
    const { queue, jobs, onResult, show, unmount } = fixture("Suspense");
    act(() => queue().add([file("a")]));
    show(true);
    await act(async () => jobs[0].reject());
    expect(onResult).not.toHaveBeenCalled();
    if (restore) {
      show(false);
      expect(onResult).toHaveBeenCalledWith({
        id: jobs[0].id, attempt: 1, status: "failed", code: "upload",
      });
      show(true);
      show(false);
    }
    unmount();
    expect(onResult).toHaveBeenCalledTimes(restore ? 1 : 0);
  }
});

function layoutAdds(multiple: boolean, strict = false) {
  const calls: string[] = [];
  const starts: string[] = [];
  const results: string[] = [];
  const rejects: string[] = [];
  let queue!: UploadQueue<number>;

  function Child({ name }: { name: string }) {
    useLayoutEffect(() => {
      calls.push(name);
      queue.add([file(name)]);
    }, [name]);
    return null;
  }

  function Host({ revision, keyed }: { revision: number; keyed: boolean }) {
    queue = useFileUpload({
      multiple,
      concurrency: 4,
      upload: async f => {
        starts.push(revision + ":" + f.name);
        return revision;
      },
      onResult: e => results.push(e.id + ":" + (e.status === "cancelled" ? e.reason : e.status)),
      onReject: e => rejects.push(e.code),
    });
    useLayoutEffect(() => {
      calls.push("parent" + revision);
      queue.add([file("parent" + revision)]);
    }, [revision]);
    return <Child key={keyed ? revision : 0} name={"child" + revision} />;
  }

  function view(hidden: boolean, revision: number, keyed: boolean) {
    const boundary = <Activity mode={hidden ? "hidden" : "visible"}>
      <Host revision={revision} keyed={keyed} />
    </Activity>;
    return strict ? <StrictMode>{boundary}</StrictMode> : boundary;
  }
  const { rerender, unmount } = render(view(false, 1, false));
  return { calls, starts, results, rejects, unmount,
    names: () => queue.items.map(item => item.file.name),
    hide: () => rerender(view(true, 1, false)),
    reveal: (keyed: boolean) => rerender(view(false, 2, keyed)) };
}

for (const multiple of [false, true]) {
  test.each([false, true])("child then parent add in FIFO order on mount and reveal, multiple=" +
    multiple + " keyed=%s", async keyed => {
    const probe = layoutAdds(multiple);
    await act(async () => {});
    expect(probe.calls).toEqual(["child1", "parent1"]);
    expect(probe.starts).toEqual(["1:child1", "1:parent1"]);
    expect(probe.names()).toEqual(multiple ? probe.calls : ["parent1"]);
    expect(probe.results).toEqual([multiple ? "1:success" : "1:replace", "2:success"]);
    probe.hide();
    probe.reveal(keyed);
    await act(async () => {});
    expect(probe.calls).toEqual(["child1", "parent1", "child2", "parent2"]);
    expect(probe.starts).toEqual(["1:child1", "1:parent1", "2:child2", "2:parent2"]);
    expect(probe.names()).toEqual(multiple ? probe.calls : ["parent2"]);
    expect(probe.results.slice(2)).toEqual([multiple ? "3:success" : "3:replace", "4:success"]);
    expect(probe.rejects).toEqual([]);
  });

  test("StrictMode replays child and parent effects without duplicate transfers, multiple=" +
    multiple, async () => {
    const probe = layoutAdds(multiple, true);
    await act(async () => {});
    expect(probe.starts).toEqual(["1:child1", "1:parent1"]);
    expect(probe.results).toEqual([multiple ? "1:success" : "1:replace", "2:success"]);
    expect(probe.rejects).toEqual([]);
  });
}

test("unmount discards input waiting for the first layout commit", async () => {
  const probe = layoutAdds(false);
  probe.unmount();
  await act(async () => {});
  expect(probe.starts).toEqual([]);
  expect(probe.results).toEqual([]);
  expect(probe.rejects).toEqual([]);
});

test("a guarded child addition survives StrictMode replay", async () => {
  const upload = vi.fn(async () => 1);
  function Child({ add }: { add: UploadQueue<number>["add"] }) {
    const added = useRef(false);
    useLayoutEffect(() => {
      if (!added.current) add([file("once")]);
      added.current = true;
    }, [add]);
    return null;
  }
  function Parent() {
    const queue = useFileUpload({ upload });
    return <Child add={queue.add} />;
  }
  render(<StrictMode><Parent /></StrictMode>);
  await act(async () => {});
  expect(upload).toHaveBeenCalledTimes(1);
});
