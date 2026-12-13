import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, act, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Stepper, type StepperProps } from "@shared-components/stepper";

afterEach(cleanup);
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const a = { id: "a", label: "첫 단계" };
const b = { id: "b", label: "검토" };
const props: StepperProps = { steps: [a, b], renderStep: id => id, onComplete: () => {} };

test.each(["horizontal", "vertical"] as const)("keyboard, label, focus and failure in %s", async orientation => {
  const user = userEvent.setup();
  let valid = false;
  const label = vi.fn((step, current, passed) => <span>{current ? "현재 " : passed ? "작성한 " : ""}{step.label}</span>);
  const view = <Stepper {...props} orientation={orientation} className="custom" renderLabel={label}
    steps={[{ ...a, validate: () => valid }, b]} />;
  render(view);
  expect(screen.getByRole("region").classList.contains("custom")).toBe(true);
  expect(button("1. 현재 첫 단계").getAttribute("aria-current")).toBe("step");
  await user.tab();
  expect(document.activeElement).toBe(button("2. 검토"));
  await user.keyboard("{Enter}");
  expect(document.activeElement).toBe(screen.getByRole("alert"));
  await user.click(button("다음"));
  expect(document.activeElement).toBe(screen.getByRole("alert"));
  valid = true;
  await user.click(button("다음"));
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "2. 검토" }));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(button("1. 작성한 첫 단계 완료").textContent).toContain("완료");
  expect(button("2. 현재 검토").textContent).toContain("현재");
  expect(screen.getByRole<HTMLProgressElement>("progressbar").value).toBe(50);
  await user.click(button("이전"));
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "1. 첫 단계" }));
});

test("pending buttons block repeated clicks and late failure cannot steal focus after removal", async () => {
  const user = userEvent.setup();
  let reject!: () => void;
  const pending = new Promise<boolean>((_, no) => { reject = () => no(Error("secret")); });
  const validate = vi.fn(() => pending);
  const { rerender } = render(<Stepper {...props} steps={[{ ...a, validate }, b]} />);
  await user.dblClick(button("다음"));
  await user.click(button("2. 검토"));
  expect(screen.getByRole("status").textContent).toContain("검증 중");
  expect(validate).toHaveBeenCalledTimes(1);
  rerender(<Stepper {...props} steps={[b]} renderStep={() => <input />} />);
  expect(document.activeElement).toBe(screen.getByRole("heading"));
  const input = screen.getByRole("textbox");
  await user.click(input);
  await act(async () => reject());
  expect(document.activeElement).toBe(input);
  expect(screen.queryByRole("alert")).toBeNull();
});

test("empty UI, text escaping, host content remount and completed controls", async () => {
  const user = userEvent.setup();
  const renderStep = vi.fn(() => <input defaultValue="" />);
  const onComplete = vi.fn();
  const { rerender } = render(<Stepper {...props} steps={[]} renderStep={renderStep} />);
  expect(renderStep).not.toHaveBeenCalled();
  expect(button("다음").disabled).toBe(true);
  expect(screen.getByRole("heading").textContent).toContain("없습니다");
  rerender(<Stepper {...props} steps={[{ ...a, label: "<img>" }, b]} renderStep={renderStep}
    onComplete={onComplete} />);
  expect(screen.queryByRole("img")).toBeNull();
  await user.type(screen.getByRole("textbox"), "uncontrolled");
  await user.click(button("다음"));
  expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("");
  await user.dblClick(button("완료"));
  expect(onComplete).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("status").textContent).toContain("완료 통지됨");
  expect(screen.getAllByRole<HTMLButtonElement>("button").every(el => el.disabled)).toBe(true);
});

test.each([{ orientation: "bad" }, { renderStep: null }, { className: 1 },
  { renderLabel: false }, { onComplete: "bad" }])("rejects invalid props %#", bad => {
  expect(() => render(<Stepper {...props} {...bad as unknown as StepperProps} />)).toThrow(TypeError);
});

test("completion respects the host moving focus to the next screen", async () => {
  const user = userEvent.setup();
  render(<>
    <Stepper {...props} steps={[a]} onComplete={() => button("결과 보기").focus()} />
    <button type="button">결과 보기</button>
  </>);
  await user.click(button("완료"));
  expect(screen.getByRole("status").textContent).toContain("완료 통지됨");
  expect(document.activeElement).toBe(button("결과 보기"));
});

test.each(["success", "failure", "external", "parent"])("iframe completion focus follows its own document on %s", async mode => {
  const frame = document.body.appendChild(document.createElement("iframe"));
  const doc = frame.contentDocument!;
  const user = userEvent.setup({ document: doc });
  const container = doc.body.appendChild(doc.createElement("div"));
  const view = within(container);
  const host = doc.body.appendChild(doc.createElement("button"));
  const parent = document.body.appendChild(document.createElement("button"));
  const onComplete = () => {
    if (mode === "parent") parent.focus();
    if (mode === "failure") throw Error("private");
    if (mode === "external") host.focus();
  };
  const mounted = render(<Stepper {...props} steps={[a]} onComplete={onComplete} />, { container });
  try {
    const finish = view.getByRole("button", { name: "완료" });
    finish.focus();
    await user.click(finish);
    if (mode === "parent") expect(document.activeElement).toBe(parent);
    else expect(doc.activeElement).toBe(mode === "external" ? host :
      view.getByRole(mode === "failure" ? "alert" : "heading"));
  } finally {
    mounted.unmount();
    frame.remove();
    parent.remove();
  }
});

test("translated names, statuses and safe errors follow the visible controls", async () => {
  const user = userEvent.setup();
  const messages = {
    region: "Wizard", progress: "Progress", completed: "done", passed: " steps passed",
    pending: "Checking", finished: "Completed", empty: "No steps", back: "Back", next: "Next",
    finish: "Finish", validationError: "Check your input", completionError: "Cannot finish",
  };
  let resolve!: (valid: boolean) => void;
  const validate = vi.fn(() => true as boolean | Promise<boolean>)
    .mockImplementationOnce(() => new Promise<boolean>(yes => { resolve = yes; }));
  const steps = [{ ...a, label: "Name", validate }, { ...b, label: "Review" }];
  const onComplete = () => { throw Error("private"); };
  const { rerender } = render(<Stepper {...props} messages={messages} steps={[]} />);
  expect(screen.getByRole("heading").textContent).toBe("No steps");
  rerender(<Stepper {...props} messages={messages} steps={steps} onComplete={onComplete} />);
  expect(screen.getByRole("region", { name: "Wizard" })).toBeTruthy();
  expect(screen.getByRole("progressbar", { name: "Progress" })).toBeTruthy();
  expect(button("Back").textContent).toBe("Back");
  await user.click(button("Next"));
  expect(screen.getByRole("status").textContent).toBe("0/2 steps passed · Checking");
  await act(async () => resolve(false));
  expect(screen.getByRole("alert").textContent).toBe("Check your input");
  await user.click(button("Next"));
  expect(button("1. Name done").textContent).toContain("Name");
  await user.click(button("Finish"));
  expect(screen.getByRole("status").textContent).toBe("2/2 steps passed · Completed");
  expect(screen.getByRole("alert").textContent).toBe("Cannot finish");
  expect(document.body.textContent).not.toMatch(/[가-힣]|private/);
});

test.each([null, [], "bad", { next: " " }, { progress: 1 }])("invalid messages %#", messages => {
  expect(() => render(<Stepper {...props} messages={messages as never} />)).toThrow(TypeError);
});

test.each(["alert", "input", "outside"])("removing an error respects focus on %s", async mode => {
  const user = userEvent.setup();
  const view = (revision: number) => <>
    <Stepper {...props} steps={[{ ...a, revision, validate: () => false }, b]}
      renderStep={() => <input aria-label="값" />} />
    <button type="button">외부</button>
  </>;
  const { rerender } = render(view(0));
  await user.click(button("다음"));
  expect(document.activeElement).toBe(screen.getByRole("alert"));
  if (mode === "input") screen.getByRole("textbox").focus();
  if (mode === "outside") button("외부").focus();
  rerender(view(1));
  expect(screen.queryByRole("alert")).toBeNull();
  const expected = mode === "alert" ? screen.getByRole("heading") :
    mode === "input" ? screen.getByRole("textbox") : button("외부");
  expect(document.activeElement).toBe(expected);
});

test("custom phrasing is part of the accessible name at each step", async () => {
  const user = userEvent.setup();
  render(<Stepper {...props} renderLabel={(step, current, passed) =>
    <strong>{current ? "현재" : passed ? "작성한" : "다음"} {step.label}</strong>} />);
  expect(button("1. 현재 첫 단계").getAttribute("aria-current")).toBe("step");
  await user.click(button("2. 다음 검토"));
  expect(button("1. 작성한 첫 단계 완료").textContent).toContain("작성한 첫 단계");
  expect(button("2. 현재 검토").getAttribute("aria-current")).toBe("step");
});

test("fallback labels and partial translations preserve the remaining defaults", () => {
  render(<Stepper {...props} messages={{ next: "계속" }}
    renderLabel={(_, current) => current ? null : undefined} />);
  expect(button("1. 첫 단계").getAttribute("aria-current")).toBe("step");
  expect(button("2. 검토").disabled).toBe(false);
  expect(button("이전").disabled).toBe(true);
  expect(button("계속").textContent).toBe("계속");
});
