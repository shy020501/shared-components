import { useCallback, useId, useRef } from "react";
import { useFileUpload } from "./queue";
import type { FileUploadProps } from "./types";
import "./upload.css";

function reason(code: string) {
  switch (code) {
    case "count": return "파일 개수 초과";
    case "size": return "파일 크기 초과";
    case "type": return "허용되지 않은 형식";
    case "duplicate": return "이미 추가된 파일";
    default: return "파일 검사를 통과하지 못했습니다";
  }
}

function usePickerFocus() {
  const picker = useRef<HTMLInputElement>(null);
  // A focused action may disappear on asynchronous completion or replacement.
  const trackFocus = useCallback((button: HTMLButtonElement | null) => {
    if (button) return () => {
      if (button === button.ownerDocument.activeElement) picker.current?.focus();
    };
  }, []);
  return { picker, trackFocus };
}

export function FileUpload<R>({ className, renderFile, ...options }: FileUploadProps<R>) {
  if (className !== undefined && typeof className !== "string") throw new TypeError("className");
  if (renderFile !== undefined && typeof renderFile !== "function") throw new TypeError("renderFile");
  const queue = useFileUpload(options);
  const help = useId();
  const names = new Map<string, number>();
  for (const { file } of queue.items) names.set(file.name, (names.get(file.name) ?? 0) + 1);
  const { picker, trackFocus } = usePickerFocus();

  return (
    <div className={className} data-sc-upload="">
      <div {...queue.dropProps} data-upload-zone="">
        <span id={help}>
          파일을 선택하거나 여기에 놓으세요. {options.multiple
            ? `최대 ${options.maxFiles ?? 10}개` : "1개, 새 파일로 교체"}
          {options.maxBytes !== undefined && ` · 파일당 최대 ${options.maxBytes} B`}
          {options.accept && ` · ${options.accept}`}
        </span>
        <input {...queue.inputProps} ref={picker} aria-label="파일 선택" aria-describedby={help} />
      </div>
      <div role="alert">
        {queue.rejections.map(({ id, name, code, source }) => (
          <div key={id}><bdi>{name}</bdi> · {reason(source === "host" ? "validation" : code)}</div>
        ))}
      </div>
      <ul aria-label="파일 대기열">
        {queue.items.map(item => {
          const { id, file, status, progress } = item;
          const suffix = names.get(file.name)! > 1 ? ` (파일 ${id})` : "";
          const name = file.name + suffix;
          const active = status === "uploading" || status === "queued";
          const action = active ? "취소" : "재시도";
          const label = {
            queued: "대기 중", success: "완료", failed: "전송 실패", cancelled: "취소됨",
            uploading: progress === null ? "전송 중 · 진행률 미상" : `전송 중 · ${progress}%`,
          }[status];
          return (
            <li key={id}>
              <div>
                <bdi>{file.name}</bdi>{suffix} · {file.size} B
                {renderFile && <div>{renderFile(item)}</div>}
                <div role="status" aria-atomic="true">
                  <span data-upload-hidden="">{name} </span>{label}
                </div>
                {status === "uploading" && (
                  <progress aria-label={`${name} 진행률`} value={progress ?? undefined} max={100} />
                )}
              </div>
              {status !== "success" && (
                <button ref={trackFocus} type="button" aria-label={`${action} ${name}`}
                  onClick={() => active ? queue.cancel(id) : queue.retry(id)}>{action}</button>
              )}
              <button ref={trackFocus} type="button" aria-label={`제거 ${name}`}
                onClick={() => queue.remove(id)}>제거</button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
