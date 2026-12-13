import { useCallback, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  FileUpload, useFileUpload, type UploadOptions, type UploadResult,
} from "@shared-components/file-upload";

function Thumbnail({ file }: { file: File }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (file.type !== "image/png") return;
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return url ? <img width={40} height={40} alt="" src={url} /> : null;
}

function usePickerFocus() {
  const picker = useRef<HTMLInputElement>(null);
  const trackFocus = useCallback((button: HTMLButtonElement | null) => {
    if (button) return () => {
      if (button.ownerDocument.activeElement === button) picker.current?.focus();
    };
  }, []);
  return { picker, trackFocus };
}

export function Cards<R>(options: UploadOptions<R>) {
  const queue = useFileUpload(options);
  const help = useId();
  const names = new Map<string, number>();
  for (const { file } of queue.items) names.set(file.name, (names.get(file.name) ?? 0) + 1);
  const { picker, trackFocus } = usePickerFocus();
  return (
    <section aria-label="첨부 카드" style={{ overflowWrap: "anywhere" }}>
      <div {...queue.dropProps} style={{ padding: 12, border: "1px dashed currentColor" }}>
        <label>파일 선택
          <input {...queue.inputProps} ref={picker} aria-describedby={help} style={{ maxWidth: "100%" }} />
        </label>
        <div id={help}>
          파일을 놓아도 됩니다. {options.multiple ? `최대 ${options.maxFiles ?? 10}개` : "1개, 새 파일로 교체"}
          {options.maxBytes !== undefined && ` · 파일당 최대 ${options.maxBytes} B`}
          {options.accept && ` · ${options.accept}`}
        </div>
      </div>
      <div role="alert">
        {queue.rejections.map(({ id, name, code, source }) => (
          <div key={id}>
            <bdi>{name}</bdi> · {source === "host" ? "파일 검사 실패" : code === "count" ? "파일 개수 초과" :
              code === "size" ? "파일 크기 초과" : code === "duplicate" ? "이미 추가된 파일" :
              code === "type" ? "허용되지 않은 형식" : "파일 검사 실패"}
          </div>
        ))}
      </div>
      <div style={{ display: "grid", gap: 12,
        gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,14rem),1fr))" }}>
        {queue.items.map(row => {
          const { id, file, progress, status } = row;
          const suffix = names.get(file.name)! > 1 ? ` (파일 ${id})` : "";
          const name = file.name + suffix;
          const retry = status === "cancelled" || status === "failed";
          const action = retry ? "재시도" : "취소";
          const message = {
            queued: "대기 중", failed: "전송 실패", success: "완료", cancelled: "취소됨",
            uploading: progress === null ? "전송 중 · 진행률 미상" : `전송 중 · ${progress}%`,
          }[status];
          return (
            <article key={id} style={{ padding: 12, border: "1px solid", borderRadius: 10 }}>
              <Thumbnail file={file} />
              <div role="status" aria-atomic="true"><bdi>{file.name}</bdi>{suffix} {message}</div>
              <p>{file.size} B · {row.attempt}차</p>
              {status !== "success" && (
                <button ref={trackFocus} type="button" aria-label={`${action} ${name}`}
                  onClick={() => retry ? queue.retry(id) : queue.cancel(id)}>{action}</button>
              )}
              <button ref={trackFocus} type="button" aria-label={`제거 ${name}`}
                onClick={() => queue.remove(id)}>제거</button>
            </article>
          );
        })}
      </div>
    </section>
  );
}

// The smoke check needs no backend. The browser test injects a real HTTP transport.
export async function verify() {
  const root = createRoot(document.getElementById("root")!);
  const results: UploadResult<number>[] = [];
  const options: UploadOptions<number> = {
    upload: async (file, { report }) => { report(50); return file.size; },
    onResult: event => { results.push(event); },
    multiple: true, maxFiles: 2, accept: ".txt",
  };
  flushSync(() => root.render(<><FileUpload {...options} /><Cards {...options} /></>));
  const inputs = document.querySelectorAll<HTMLInputElement>('#root input[type="file"]');
  if (inputs.length !== 2) throw Error("inputs");
  for (const input of inputs) {
    const data = new DataTransfer();
    data.items.add(new File(["demo"], "demo.txt"));
    input.files = data.files;
    flushSync(() => input.dispatchEvent(new Event("change", { bubbles: true })));
  }
  await new Promise<void>(done => requestAnimationFrame(() => done()));
  if (results.length !== 2 || !results.every(e => e.status === "success" && e.value === 4) ||
      Array.from(document.querySelectorAll('[role="status"]')).filter(
        element => element.textContent?.includes("완료")).length !== 2) throw Error("results");
}
