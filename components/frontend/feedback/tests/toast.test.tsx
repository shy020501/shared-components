import { startTransition, StrictMode } from "react";
import { flushSync } from "react-dom";
import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ToastProvider, useToast, type ToastOptions } from "@shared-components/feedback";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Trigger({ options }: { options: ToastOptions }) {
  const { push } = useToast();
  return <button onClick={() => push(options)}>추가</button>;
}

test("simultaneous and staggered messages expire independently, including duplicates", () => {
  vi.useFakeTimers();
  render(
    <StrictMode>
      <ToastProvider className="notifications">
        <Trigger options={{ message: "저장", tone: "success", durationMs: 100, className: "done" }} />
        <Trigger options={{ message: "기본" }} />
      </ToastProvider>
    </StrictMode>
  );
  const [quick, normal] = screen.getAllByRole("button");
  fireEvent.click(quick);
  fireEvent.click(normal);
  act(() => vi.advanceTimersByTime(50));
  fireEvent.click(quick);
  const region = document.querySelector(".notifications")!;
  expect(region.getAttribute("aria-live")).toBe("polite");
  expect(region.querySelectorAll(".done[data-tone=success]")).toHaveLength(2);
  expect(Array.from(region.querySelectorAll("[data-tone]"), el => el.getAttribute("data-tone")))
    .toEqual(["success", "info", "success"]);
  act(() => vi.advanceTimersByTime(50));
  expect(screen.getAllByText("저장")).toHaveLength(1);
  act(() => vi.advanceTimersByTime(50));
  expect(screen.queryByText("저장")).toBeNull();
  act(() => vi.advanceTimersByTime(4849));
  expect(screen.getByText("기본")).toBeTruthy();
  act(() => vi.advanceTimersByTime(1));
  expect(region.childElementCount).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});

test("zero persists, focused dismiss pauses, blur restarts", () => {
  vi.useFakeTimers();
  render(
    <ToastProvider dismissLabel="제거">
      <Trigger options={{ message: "유지", durationMs: 0 }} />
      <Trigger options={{ message: "잠시", durationMs: 10 }} />
    </ToastProvider>
  );
  const [keep, short] = screen.getAllByRole("button");
  fireEvent.click(keep);
  fireEvent.click(short);
  act(() => screen.getByRole("button", { name: "제거 잠시" }).focus());
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "제거 잠시" }));
  act(() => vi.advanceTimersByTime(10000));
  expect(screen.getByText("잠시")).toBeTruthy();
  act(() => keep.focus());
  act(() => vi.advanceTimersByTime(10));
  expect(screen.queryByText("잠시")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "제거 유지" }));
  expect(screen.queryByText("유지")).toBeNull();
});

test("unmount clears every pending timer", () => {
  vi.useFakeTimers();
  const { result, unmount } = renderHook(useToast, { wrapper: ToastProvider });
  act(() => {
    result.current.push({ message: "첫째", durationMs: 1 });
    result.current.push({ message: "둘째", durationMs: 2147483647 });
    result.current.push({ message: "유지", durationMs: 0 });
  });
  expect(vi.getTimerCount()).toBe(2);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

test("batched pushes have independent idempotent dismiss functions", () => {
  vi.useFakeTimers();
  const { result } = renderHook(useToast, { wrapper: ToastProvider });
  let dismiss: () => void;
  act(() => {
    dismiss = result.current.push({ message: "첫째" });
    result.current.push({ message: "둘째" });
  });
  expect(vi.getTimerCount()).toBe(2);
  act(() => { dismiss(); dismiss(); });
  expect(screen.queryByText("첫째")).toBeNull();
  expect(screen.getByText("둘째")).toBeTruthy();
  expect(vi.getTimerCount()).toBe(1);
});

test("each provider isolates its notices and treats markup as text", async () => {
  const message = "<img src=x onerror='throw 1'>";
  render(
    <ToastProvider className="outer">
      <ToastProvider className="inner"><Trigger options={{ message }} /></ToastProvider>
    </ToastProvider>
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole("button"));
  expect(within(document.querySelector<HTMLElement>(".inner")!).getByText(message)).toBeTruthy();
  expect(document.querySelector(".outer")!.childElementCount).toBe(0);
  expect(document.querySelector("img")).toBeNull();
  await user.tab();
  await user.keyboard("{Enter}");
  expect(screen.queryByText(message)).toBeNull();
});

test("missing provider and invalid inputs fail before scheduling", () => {
  vi.useFakeTimers();
  expect(() => renderHook(useToast)).toThrow("useToast requires ToastProvider");
  const { result } = renderHook(useToast, { wrapper: ToastProvider });
  expect(() => result.current.push({ message: "  " })).toThrow(TypeError);
  for (const durationMs of [-1, 1.5, NaN, Infinity, 2147483648]) {
    expect(() => result.current.push({ message: "검사", durationMs })).toThrow(RangeError);
  }
  expect(vi.getTimerCount()).toBe(0);
});

test("keyboard dismissal moves to the next notice, then previous, then back outside", async () => {
  const user = userEvent.setup();
  function Publish() {
    const { push } = useToast();
    return <button onClick={() => {
      for (const message of ["A", "B", "C"]) push({ message, durationMs: 0 });
    }}>발행</button>;
  }
  render(<ToastProvider><Publish /></ToastProvider>);
  const trigger = screen.getByRole("button");
  await user.click(trigger);
  await user.tab();
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "알림 닫기 B" }));
  await user.keyboard("{Enter}");
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "알림 닫기 C" }));
  await user.keyboard(" ");
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "알림 닫기 A" }));
  await user.keyboard("{Enter}");
  expect(document.activeElement).toBe(trigger);
});

test("programmatic dismissal preserves unrelated focus and restores the latest entry point", async () => {
  const user = userEvent.setup();
  let dismiss: () => void;
  function Publish() {
    const { push } = useToast();
    return <button onClick={() => { dismiss = push({ message: "확인", durationMs: 0 }); }}>발행</button>;
  }
  render(<ToastProvider><Publish /><button>계속</button></ToastProvider>);
  const trigger = screen.getByText("발행");
  const other = screen.getByText("계속");
  await user.click(trigger);
  await user.tab();
  act(() => dismiss());
  expect(document.activeElement).toBe(other);
  await user.click(trigger);
  await user.tab();
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "알림 닫기 확인" }));
  act(() => dismiss());
  expect(document.activeElement).toBe(other);
});

test("batched removals focus the next surviving notice without overriding host focus", async () => {
  const user = userEvent.setup();
  const dismiss: Array<() => void> = [];
  function Publish() {
    const { push } = useToast();
    return <button onClick={() => {
      for (const message of ["A", "B", "C", "D"]) dismiss.push(push({ message, durationMs: 0 }));
    }}>발행</button>;
  }
  render(<ToastProvider><Publish /></ToastProvider>);
  const trigger = screen.getByRole("button");
  await user.click(trigger);
  await user.tab();
  await user.tab();
  act(() => { dismiss[0](); dismiss[1](); });
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "알림 닫기 C" }));
  act(() => { dismiss[2](); trigger.focus(); });
  expect(document.activeElement).toBe(trigger);
});

test.each(["immediate", "transition", "host focus"])(
  "restores focus when a new toast commits before removal (%s)",
  async mode => {
    const user = userEvent.setup();
    let replace: () => void;
    let intermediate: string[] = [];
    function Publisher() {
      const { push } = useToast();
      return <button onClick={() => {
        const dismiss = push({ message: "A", durationMs: 0 });
        replace = () => {
          if (mode === "immediate") dismiss();
          else startTransition(dismiss);
          flushSync(() => push({ message: "B", durationMs: 0 }));
          intermediate = screen.getAllByText(/^[AB]$/).map(el => el.textContent!);
          if (mode === "host focus") screen.getByText("호스트").focus();
        };
      }}>발행</button>;
    }
    render(
      <StrictMode>
        <div onKeyDown={event => { if (event.key === "Delete") replace(); }}>
          <button>호스트</button>
          <ToastProvider><Publisher /></ToastProvider>
        </div>
      </StrictMode>
    );
    const trigger = screen.getByText("발행");
    await user.click(trigger);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "알림 닫기 A" }));
    await user.keyboard("{Delete}");
    expect(intermediate).toEqual(mode === "immediate" ? ["B"] : ["A", "B"]);
    expect(screen.queryByText("A")).toBeNull();
    const target = mode === "host focus" ? screen.getByText("호스트") :
      screen.getByRole("button", { name: "알림 닫기 B" });
    expect(document.activeElement).toBe(target);
  },
);

test("custom notices keep independent clocks across providers, re-renders and unmount", () => {
  vi.useFakeTimers();
  function Host({ prefix }: { prefix: string }) {
    return (
      <ToastProvider className="outer" renderToast={({ message, tone, dismissButton }) =>
        <article>{dismissButton}<strong>{prefix} {tone}</strong>{message}</article>}>
        <Trigger options={{ message: "첫째", durationMs: 100 }} />
        <Trigger options={{ message: "둘째", durationMs: 200, tone: "warning" }} />
        <ToastProvider dismissLabel="지우기" renderToast={({ message, dismissButton }) =>
          <aside>{message}{dismissButton}</aside>}>
          <Trigger options={{ message: "<img>", durationMs: 300 }} />
        </ToastProvider>
      </ToastProvider>
    );
  }
  const { rerender, unmount } = render(<Host prefix="유형" />);
  screen.getAllByRole("button").forEach(button => fireEvent.click(button));
  const region = document.querySelector(".outer")!;
  expect(region.getAttribute("aria-live")).toBe("polite");
  expect(screen.getAllByRole("article").map(node => node.textContent)).toEqual(["×유형 info첫째", "×유형 warning둘째"]);
  expect(screen.getByRole("complementary").textContent).toBe("<img>×");
  expect(document.querySelector("img")).toBeNull();
  const focused = screen.getByRole("button", { name: "알림 닫기 둘째" });
  act(() => focused.focus());
  act(() => vi.advanceTimersByTime(50));
  rerender(<Host prefix="상태" />);
  expect(screen.getByText("상태 warning")).toBeTruthy();
  act(() => vi.advanceTimersByTime(151));
  expect(screen.getAllByRole("article")).toHaveLength(1);
  expect(document.activeElement).toBe(focused);
  act(() => screen.getByRole("button", { name: "지우기 <img>" }).focus());
  act(() => vi.advanceTimersByTime(199));
  expect(screen.getByText("둘째")).toBeTruthy();
  act(() => vi.advanceTimersByTime(1));
  expect(screen.queryByRole("article")).toBeNull();
  act(() => screen.getAllByText("추가")[0].focus());
  act(() => vi.advanceTimersByTime(0));
  expect(vi.getTimerCount()).toBe(1);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

test("changing the layout of a focused notice preserves pause, dismissal and return focus", () => {
  vi.useFakeTimers();
  const publisher = <Trigger options={{ message: "내용", durationMs: 10 }} />;
  const { rerender } = render(<ToastProvider>{publisher}</ToastProvider>);
  const opener = screen.getByRole("button");
  opener.focus();
  fireEvent.click(opener);
  act(() => screen.getByRole("button", { name: "알림 닫기 내용" }).focus());
  rerender(<ToastProvider renderToast={({ message, dismissButton }) =>
    <article>{dismissButton}{message}</article>}>{publisher}</ToastProvider>);
  const button = screen.getByRole("button", { name: "알림 닫기 내용" });
  expect(screen.getByRole("article").contains(button)).toBe(true);
  expect(document.activeElement).toBe(button);
  act(() => vi.advanceTimersByTime(20));
  fireEvent.click(button);
  expect(screen.queryByRole("article")).toBeNull();
  expect(document.activeElement).toBe(opener);
  act(() => vi.advanceTimersByTime(0));
  expect(vi.getTimerCount()).toBe(0);
});

test.each([false, true])("host autofocus restarts the full timeout across layout changes (initial custom: %s)", custom => {
  vi.useFakeTimers();
  const view = (search: boolean) => (
    <ToastProvider renderToast={search !== custom ? ({ message, dismissButton }) =>
      <article>{message}{dismissButton}</article> : undefined}>
      <Trigger options={{ message: "완료", durationMs: 700 }} />
      {search && <input autoFocus aria-label="검색" />}
    </ToastProvider>
  );
  const { rerender } = render(view(false));
  fireEvent.click(screen.getByRole("button"));
  act(() => vi.advanceTimersByTime(300));
  const dismiss = screen.getByRole("button", { name: "알림 닫기 완료" });
  act(() => dismiss.focus());
  act(() => vi.advanceTimersByTime(850));
  expect(document.activeElement).toBe(dismiss);
  rerender(view(true));
  const input = screen.getByRole("textbox", { name: "검색" });
  expect(dismiss.isConnected).toBe(false);
  expect(document.activeElement).toBe(input);
  act(() => vi.advanceTimersByTime(699));
  expect(screen.getByText("완료")).toBeTruthy();
  act(() => vi.advanceTimersByTime(1));
  expect(screen.queryByText("완료")).toBeNull();
  expect(document.activeElement).toBe(input);
  expect(vi.getTimerCount()).toBe(0);
});
