import { createRoot } from "react-dom/client";
import { FileUpload, type UploadOptions, type UploadResult } from "@shared-components/file-upload";
import { Cards, verify } from "./basic";

// Local exercise only. The fixture server checks a synthetic permission.
const params = new URLSearchParams(location.search);
const events: UploadResult<string>[] = [];
const rejected: string[] = [];
const refs: WeakRef<File>[] = [];
const counts = { listeners: 0, aborts: 0 };

const options: UploadOptions<string> = {
  multiple: params.has("multi"),
  maxFiles: 3,
  maxBytes: 4096,
  accept: "text/plain,image/png",
  validate: file => file.name === "blocked.txt" ? "policy" : null,
  onResult: e => { events.push(e); },
  onReject: e => { rejected.push(e.code); },
  async upload(file, { signal, report, attempt }) {
    refs.push(new WeakRef(file));
    const aborted = () => { counts.aborts++; };
    signal.addEventListener("abort", aborted);
    counts.listeners++;
    try {
      report(null);
      const response = await fetch("/upload", {
        method: "POST", signal, body: file,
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

if (params.has("smoke")) {
  void verify().then(() => { document.title = "Passed"; });
} else {
  const root = createRoot(document.getElementById("root")!);
  root.render(params.has("cards") ? <Cards {...options} /> :
    <FileUpload {...options} className="fixture"
      renderFile={item => <small>{item.attempt}차</small>} />);
  Object.assign(window, { events, rejected, counts, refs, closeQueue: () => root.unmount() });
}
