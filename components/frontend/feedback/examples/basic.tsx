import { startTransition, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  Alert, ConfirmDialog, EmptyState, Loading, Modal, ToastProvider, useToast, type EmptyStateProps,
} from "@shared-components/feedback";

function FeedbackExample() {
  const { push } = useToast();
  const [panel, setPanel] = useState<"details" | "confirm" | null>(null);
  const [requests, setRequests] = useState(0);
  const close = () => setPanel(null);
  const empty: EmptyStateProps = {
    title: "저장된 항목이 없습니다",
    action: <button type="button" id="retry" onClick={() => setRequests(n => n + 1)}>다시 불러오기</button>,
  };
  return (
    <>
      <Alert tone="warning">오프라인 상태입니다</Alert>
      <EmptyState {...empty} />
      {requests > 0 && <Loading label={`동기화 대기 중 (${requests})`} />}
      <button type="button" id="details" onClick={() => setPanel("details")}>자세히 보기</button>
      <button type="button" id="ask" onClick={() => setPanel("confirm")}>요청 취소</button>
      <Modal open={panel === "details"} title="동기화 상태" onClose={close}>
        <button type="button" disabled>연결 대기</button>
        <a>현재 섹션</a>
        <label>검색<input id="sync-search" type="search" /></label>
        <a href="#sync-search">검색으로 이동</a>
        <button type="button" onClick={close}>돌아가기</button>
      </Modal>
      <ConfirmDialog open={panel === "confirm"} title="요청을 취소할까요?"
        onCancel={close} onConfirm={() => {
          setRequests(0);
          close();
          push({ message: "취소했습니다", tone: "success", durationMs: 0 });
        }}>
        대기 중인 요청을 모두 지웁니다.
      </ConfirmDialog>
    </>
  );
}

// Exercise the host's priority boundary in the real browser before the demo.
async function verifyReplacement(container: HTMLElement, root: ReturnType<typeof createRoot>) {
  let replace: () => void;
  function Publisher() {
    const { push } = useToast();
    return (
      <button type="button" onClick={() => {
        const dismiss = push({ message: "대기", durationMs: 0 });
        replace = () => {
          startTransition(dismiss);
          flushSync(() => push({ message: "완료", durationMs: 0 }));
        };
      }}>발행</button>
    );
  }
  flushSync(() => root.render(<ToastProvider key="replacement"><Publisher /></ToastProvider>));
  const trigger = container.querySelector("button")!;
  trigger.focus();
  flushSync(() => trigger.click());
  const first = container.querySelector<HTMLButtonElement>("[aria-live] button")!;
  first.focus();
  replace!();
  const buttons = container.querySelectorAll<HTMLButtonElement>("[aria-live] button");
  if (buttons.length !== 2 || !first.matches(":focus")) throw Error("expected pending removal");
  for (let frame = 0; first.isConnected && frame < 60; frame++) {
    await new Promise(resolve => requestAnimationFrame(resolve));
  }
  if (first.isConnected || !buttons[1].matches(":focus")) throw Error("replacement focus");
  flushSync(() => buttons[1].click());
  if (!trigger.matches(":focus")) throw Error("replacement return");
}

export async function verify() {
  const container = document.getElementById("root")!;
  const root = createRoot(container);
  await verifyReplacement(container, root);
  flushSync(() => root.render(<ToastProvider><FeedbackExample /></ToastProvider>));
  function click(selector: string) {
    const button = container.querySelector<HTMLButtonElement>(selector)!;
    button.focus();
    flushSync(() => button.click());
  }
  click("#retry");
  if (!container.textContent?.includes("동기화 대기 중 (1)")) throw Error("retry");
  click("#details");
  const dialog = container.querySelector("dialog")!;
  if (!dialog.matches(":modal") || !dialog.querySelector("input:focus") ||
      getComputedStyle(dialog).padding === "0px") throw Error("modal");
  click("dialog .sc-feedback-button");
  if (dialog.isConnected || !container.querySelector("#details:focus")) throw Error("close");
  click("#ask");
  click("dialog .sc-feedback-primary");
  if (!container.textContent?.includes("취소했습니다") || document.activeElement?.id !== "ask" ||
      container.textContent.includes("동기화 대기 중")) throw Error("confirm");
  click("[aria-live] button");
  if (container.textContent?.includes("취소했습니다")) throw Error("dismiss");
  click("#retry");
}
