import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, act } from "@testing-library/react";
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
  const label = vi.fn((step, current, passed) => <span>{current && "현재"}{step.label}{passed && "완료"}</span>);
  const view = <Stepper {...props} orientation={orientation} className="custom" renderLabel={label}
    steps={[{ ...a, validate: () => valid }, b]} />;
  render(view);
  expect(screen.getByRole("region").classList.contains("custom")).toBe(true);
  expect(button("1. 첫 단계").getAttribute("aria-current")).toBe("step");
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
  expect(button("1. 첫 단계 완료").textContent).toContain("완료");
  expect(button("2. 검토").textContent).toContain("현재");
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
