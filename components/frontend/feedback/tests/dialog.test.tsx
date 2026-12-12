import { StrictMode, useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConfirmDialog, Modal } from "@shared-components/feedback";

// jsdom lacks showModal and close. Only emulate opening, initial focus and
// closing here. Native modality and Tab traversal are exercised in Chrome.
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
    this.querySelector("button")?.focus();
  };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
});

test("controlled modal requests closure, respects the host, restores focus on removal", async () => {
  const close = vi.fn();
  const user = userEvent.setup();
  function Host() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button onClick={() => setOpen(true)}>열기</button>
        <Modal open={open} title="<b>설정</b>" className="panel" onClose={close}>
          <button onClick={() => setOpen(false)}>저장</button>
        </Modal>
      </>
    );
  }
  render(<StrictMode><Host /></StrictMode>);
  const opener = screen.getByRole("button");
  expect(screen.queryByRole("dialog")).toBeNull();
  await user.click(opener);
  const dialog = screen.getByRole("dialog", { name: "<b>설정</b>" });
  expect(dialog.classList.contains("panel")).toBe(true);
  expect(dialog.getAttribute("aria-modal")).toBe("true");
  expect(dialog.querySelector("b")).toBeNull();
  expect(document.activeElement).toBe(screen.getByText("저장"));
  await user.click(screen.getByRole("button", { name: "닫기" }));
  expect(close).toHaveBeenCalledOnce();
  expect(fireEvent(dialog, new Event("cancel", { cancelable: true }))).toBe(false);
  expect(close).toHaveBeenCalledTimes(2);
  expect(dialog.isConnected).toBe(true);
  await user.click(screen.getByText("저장"));
  expect(document.activeElement).toBe(opener);
  expect(dialog.isConnected).toBe(false);
});

test("cancel and confirm are distinct, labelled, non-submitting actions", async () => {
  const confirm = vi.fn();
  const cancel = vi.fn();
  const submit = vi.fn();
  const user = userEvent.setup();
  const { rerender } = render(
    <form onSubmit={submit}>
      <ConfirmDialog open title="결정" className="choice" onConfirm={confirm} onCancel={cancel}>
        계속할까요?
      </ConfirmDialog>
    </form>
  );
  const dialog = screen.getByRole("dialog", { name: "결정", description: "계속할까요?" });
  expect(dialog.classList.contains("choice")).toBe(true);
  expect(document.activeElement).toBe(screen.getByText("취소"));
  await user.keyboard("{Enter}");
  expect(cancel).toHaveBeenCalledOnce();
  expect(confirm).not.toHaveBeenCalled();
  await user.tab();
  expect(document.activeElement).toBe(screen.getByText("확인"));
  await user.keyboard(" ");
  expect(confirm).toHaveBeenCalledOnce();
  expect(submit).not.toHaveBeenCalled();
  rerender(<ConfirmDialog open title="결정" confirmLabel="지우기" cancelLabel="돌아가기"
    onCancel={cancel} onConfirm={confirm} />);
  expect(screen.getByText("지우기")).toBeTruthy();
  expect(screen.getByText("돌아가기")).toBeTruthy();
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  expect(cancel).toHaveBeenCalledTimes(2);
  expect(confirm).toHaveBeenCalledOnce();
  rerender(<ConfirmDialog open={false} title="결정" onCancel={cancel} onConfirm={confirm} />);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a host update can change the close label and callback without reopening", async () => {
  const previous = vi.fn();
  const current = vi.fn();
  const { rerender } = render(<Modal open title="보기" onClose={previous} />);
  const original = screen.getByRole("dialog");
  rerender(<Modal open title="상세" closeLabel="마치기" onClose={current} />);
  expect(screen.getByRole("dialog", { name: "상세" })).toBe(original);
  await userEvent.setup().click(screen.getByRole("button", { name: "마치기" }));
  expect(current).toHaveBeenCalledOnce();
  expect(previous).not.toHaveBeenCalled();
});

test("a custom header keeps the modal name and uses the latest controlled close action", async () => {
  const first = vi.fn();
  const next = vi.fn();
  const view = (title: string, onClose: () => void) => (
    <Modal open title={title} onClose={onClose} closeLabel="끝내기"
      renderContent={({ title, body, closeButton }) =>
        <><header>{closeButton}{title}</header><section>{body}</section></>}>
      <button>계속</button>
    </Modal>
  );
  const { rerender } = render(view("요약", first));
  const modal = screen.getByRole("dialog", { name: "요약" });
  const button = screen.getByRole("button", { name: "끝내기" });
  expect(document.activeElement).toBe(button);
  rerender(view("상세", next));
  expect(screen.getByRole("dialog", { name: "상세" })).toBe(modal);
  expect(document.activeElement).toBe(button);
  await userEvent.setup().keyboard("{Enter}");
  fireEvent(modal, new Event("cancel", { cancelable: true }));
  expect(next).toHaveBeenCalledTimes(2);
  expect(first).not.toHaveBeenCalled();
  expect(modal.isConnected).toBe(true);
});

test("custom confirmation keeps the description, cancel and non-submitting confirm actions", async () => {
  const cancel = vi.fn();
  const confirm = vi.fn();
  const submit = vi.fn();
  const user = userEvent.setup();
  render(
    <form onSubmit={submit}>
      <ConfirmDialog open title="변경" onCancel={cancel} onConfirm={confirm}
        cancelLabel="보류" confirmLabel="적용" renderContent={({ title, body, cancelButton, confirmButton }) =>
          <article>{title}{body}<div>{cancelButton}</div><div>{confirmButton}</div></article>}>
        <strong>변경합니다</strong>
      </ConfirmDialog>
    </form>
  );
  const dialog = screen.getByRole("dialog", { name: "변경", description: "변경합니다" });
  expect(dialog.contains(screen.getByRole("article"))).toBe(true);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "보류" }));
  await user.keyboard(" ");
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(cancel).toHaveBeenCalledTimes(2);
  expect(confirm).not.toHaveBeenCalled();
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "적용" }));
  await user.keyboard("{Enter}");
  expect(confirm).toHaveBeenCalledOnce();
  expect(submit).not.toHaveBeenCalled();
});
