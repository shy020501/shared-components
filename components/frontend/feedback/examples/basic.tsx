import { startTransition, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  Alert, ConfirmDialog, EmptyState, Loading, Modal, ToastProvider, useToast, type EmptyStateProps,
} from "@shared-components/feedback";

function Demo() {
  const [custom, setCustom] = useState(false);
  return (
    <ToastProvider renderToast={custom ? ({ message, tone, dismissButton }) => (
      <article style={{ display: "grid", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong>{tone === "success" ? "처리 완료" : "안내"}</strong>
          {dismissButton}
        </div>
        <div>{message}</div>
      </article>
    ) : undefined}>
      <label><input id="layout" type="checkbox" checked={custom}
        onChange={event => setCustom(event.target.checked)} />맞춤 배치</label>
      <FeedbackExample custom={custom} />
    </ToastProvider>
  );
}

function FeedbackExample({ custom }: { custom: boolean }) {
  const { push } = useToast();
  const [panel, setPanel] = useState<"details" | "confirm" | null>(null);
  const [requests, setRequests] = useState(0);
  const close = () => setPanel(null);
  const empty: EmptyStateProps = {
    title: "저장된 항목이 없습니다",
    className: "sync-empty",
    action: <button type="button" id="retry" onClick={() => setRequests(n => n + 1)}>다시 불러오기</button>,
  };
  return (
    <>
      <Alert tone="warning">오프라인 상태입니다</Alert>
      <EmptyState {...empty} />
      {requests > 0 && <Loading label={`동기화 대기 중 (${requests})`} />}
      <button type="button" id="details" onClick={() => setPanel("details")}>자세히 보기</button>
      <button type="button" id="ask" onClick={() => setPanel("confirm")}>요청 취소</button>
      <Modal open={panel === "details"} title="동기화 상태" onClose={close}
        renderContent={custom ? ({ title, body, closeButton }) => (
          <>
            <header style={{ display: "flex", justifyContent: "space-between", alignItems: "start" }}>
              {title}{closeButton}
            </header>
            <section style={{ marginTop: 16 }}>{body}</section>
          </>
        ) : undefined}>
        <button type="button" disabled>연결 대기</button>
        <a>현재 섹션</a>
        <label>검색<input id="sync-search" type="search" /></label>
        <a href="#sync-search">검색으로 이동</a>
        <button type="button" onClick={close}>돌아가기</button>
      </Modal>
      <ConfirmDialog open={panel === "confirm"} title="요청을 취소할까요?"
        renderContent={custom ? ({ title, body, cancelButton, confirmButton }) => (
          <div style={{ display: "grid", gap: 12 }}>
            <header>동기화 관리{title}</header>
            {body}
            {cancelButton}
            {confirmButton}
          </div>
        ) : undefined}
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
  const first = container.querySelector<HTMLButtonElement>('[aria-label="알림 닫기 대기"]')!;
  first.focus();
  replace!();
  const buttons = container.querySelectorAll<HTMLButtonElement>('[aria-label^="알림 닫기 "]');
  if (buttons.length !== 2 || !first.matches(":focus")) throw Error("expected pending removal");
  for (let frame = 0; first.isConnected && frame < 60; frame++) {
    await new Promise(resolve => requestAnimationFrame(resolve));
  }
  if (first.isConnected || !buttons[1].matches(":focus")) throw Error("replacement focus");
  flushSync(() => buttons[1].click());
  if (!trigger.matches(":focus")) throw Error("replacement return");
}

// Replacing a focused button can skip blur when another control takes focus.
async function verifyFocusTransfer(container: HTMLElement, root: ReturnType<typeof createRoot>) {
  function Publisher() {
    const { push } = useToast();
    return <button onClick={() => push({ message: "결과", durationMs: 50 })}>발행</button>;
  }
  for (const target of ["search", "modal"]) {
    const view = (open: boolean) => (
      <ToastProvider key={target} renderToast={open ? ({ message, dismissButton }) =>
        <article>{dismissButton}{message}</article> : undefined}>
        <Publisher />
        {target === "search"
          ? open && <input autoFocus aria-label="검색" />
          : <Modal open={open} title="결과" onClose={() => {}} />}
      </ToastProvider>
    );
    flushSync(() => root.render(view(false)));
    flushSync(() => container.querySelector("button")!.click());
    const selector = '[aria-label="알림 닫기 결과"]';
    const original = container.querySelector<HTMLButtonElement>(selector)!;
    flushSync(() => original.focus());
    if (!original.matches(":focus")) throw Error("toast focus");
    flushSync(() => root.render(view(true)));
    const active = document.activeElement;
    if (!active || (target === "search" ? !active.matches("input") : active.textContent !== "닫기") ||
        original.isConnected || !container.querySelector(selector)) throw Error("focus transfer");
    const deadline = performance.now() + 1000;
    while (container.querySelector(selector) && performance.now() < deadline) {
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    if (container.querySelector(selector) || document.activeElement !== active) throw Error("toast restart");
  }
}

export async function verify() {
  const container = document.getElementById("root")!;
  const root = createRoot(container);
  await verifyReplacement(container, root);
  await verifyFocusTransfer(container, root);
  flushSync(() => root.render(<Demo />));
  function click(name: string) {
    const button = Array.from(container.querySelectorAll("button"))
      .find(el => (el.getAttribute("aria-label") ?? el.textContent) === name);
    if (!button) throw Error(name);
    button.focus();
    flushSync(() => button.click());
  }
  const layout = container.querySelector<HTMLInputElement>("#layout")!;
  for (const custom of [false, true]) {
    if (custom) flushSync(() => layout.click());
    click("다시 불러오기");
    if (!container.textContent?.includes("동기화 대기 중 (1)")) throw Error("retry");
    click("자세히 보기");
    const dialog = container.querySelector("dialog")!;
    if (!dialog.matches(":modal") || getComputedStyle(dialog).padding === "0px" ||
        (custom ? document.activeElement?.textContent !== "닫기" : !container.querySelector("#sync-search:focus"))) {
      throw Error("modal");
    }
    click("닫기");
    if (dialog.isConnected || !container.querySelector("#details:focus")) throw Error("close");
    click("요청 취소");
    if (custom !== container.textContent.includes("동기화 관리")) throw Error("confirmation layout");
    click("확인");
    if (!container.textContent.includes("취소했습니다") || document.activeElement?.id !== "ask" ||
        container.textContent.includes("동기화 대기 중") || custom !== container.textContent.includes("처리 완료")) {
      throw Error("confirm");
    }
    click("알림 닫기 취소했습니다");
    if (container.textContent.includes("취소했습니다")) throw Error("dismiss");
  }
  flushSync(() => layout.click());
  click("다시 불러오기");
}
