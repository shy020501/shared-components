import { Activity, StrictMode, Suspense, useEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { FileUpload, useFileUpload, type UploadOptions, type UploadResult } from "@shared-components/file-upload";
import { Cards, verify } from "./basic";

// Local exercise only. The fixture server checks a synthetic permission.
const params = new URLSearchParams(location.search);
const suspend = params.has("suspend");
const outside: string[] = [];
const events: UploadResult<string>[] = [];
const rejected: string[] = [];
const refs: WeakRef<File>[] = [];
const counts = { listeners: 0, aborts: 0 };

const options: UploadOptions<string> = {
  multiple: params.has("multi"),
  concurrency: suspend ? 1 : 2,
  maxFiles: 3,
  maxBytes: 4096,
  accept: "text/plain,image/png",
  validate(file) {
    if (file.name === "collision.txt") return "count";
    if (file.name === "markup.txt") return "<i>private</i>";
    return file.name === "blocked.txt" ? "policy" : null;
  },
  onResult: e => { events.push(e); },
  onReject: e => { rejected.push(e.code); },
  async upload(file, { signal, report, attempt }) {
    refs.push(new WeakRef(file));
    const aborted = () => { counts.aborts++; };
    signal.addEventListener("abort", aborted);
    counts.listeners++;
    try {
      report(suspend ? 42 : null);
      const response = await fetch("/upload", {
        // The Suspense probe deliberately keeps the socket open on abort.
        method: "POST", signal: suspend ? null : signal, body: file,
        headers: { "X-Fixture": "allowed", "X-Attempt": String(attempt) },
      });
      if (!response.ok) throw Error("upload");
      return await response.text();
    } finally {
      signal.removeEventListener("abort", aborted);
      counts.listeners--;
    }
  },
};

function Outer({ children }: { children: ReactNode }) {
  const queue = useFileUpload({
    upload: async () => { outside.push("upload"); },
    onReject: () => { outside.push("reject"); },
    onResult: () => { outside.push("result"); },
  });
  return <div {...queue.dropProps}>{children}</div>;
}

// A host may keep a stale input callback after removing the view.
function RetainedInput() {
  const { inputProps, dropProps } = useFileUpload(options);
  useEffect(() => {
    Object.assign(window, { lastChange: inputProps.onChange });
  }, [inputProps]);
  return <div {...dropProps}><input aria-label="파일 선택" {...inputProps} /></div>;
}

// Keep only public controls and a pending transport, never the files or rows.
function SignalProbe() {
  const { add, items } = useFileUpload<string>({
    multiple: true,
    concurrency: 1,
    upload: (_, { signal, report }) => new Promise(resolve => {
      outside.push("start");
      Object.assign(window, { signal, report, resolve });
    }),
    onResult: e => { events.push(e); },
    onReject: e => { rejected.push(e.code); },
  });
  useEffect(() => { Object.assign(window, { add }); }, [add]);
  return <output>{items.map(row => row.status).join(",")}</output>;
}

function Block({ hidden }: { hidden: boolean }) {
  if (hidden) throw new Promise(() => {});
  return null;
}

if (params.has("smoke")) {
  void verify().then(() => { document.title = "Passed"; });
} else if (params.has("signal")) {
  const root = createRoot(document.getElementById("root")!);
  const display = (hidden: boolean) => root.render(
    <StrictMode><Activity mode={hidden ? "hidden" : "visible"}><SignalProbe /></Activity></StrictMode>,
  );
  display(false);
  Object.assign(window, { events, rejected, refs, outside, display, closeQueue: () => root.unmount() });
} else {
  const root = createRoot(document.getElementById("root")!);
  const view = params.has("retained") ? <RetainedInput /> : params.has("cards") ? <Cards {...options} /> :
    <FileUpload {...options} className="fixture"
      renderFile={item => <small>{item.attempt}차</small>} />;
  const display = (hidden: boolean) => root.render(
    <Outer>
      <Suspense fallback={<p>잠시 대기</p>}>{view}<Block hidden={hidden} /></Suspense>
    </Outer>,
  );
  display(false);
  Object.assign(window, { events, rejected, counts, refs, outside, display, closeQueue: () => root.unmount() });
}
