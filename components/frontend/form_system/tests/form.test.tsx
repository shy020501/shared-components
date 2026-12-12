import { StrictMode } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Controller } from "react-hook-form";
import { Form, type FormFields, type FormProps } from "@shared-components/form-system";

afterEach(cleanup);

type Profile = { profile: { name: string }; seats: number };

function Booking({ onSubmit }: Pick<FormProps<Profile>, "onSubmit">) {
  return (
    <Form<Profile>
      className="booking"
      defaultValues={{ profile: { name: "" }, seats: 1 }}
      onSubmit={onSubmit}
    >
      {({ register, errors, reset, isSubmitting, submitError }: FormFields<Profile>) => {
        // Registration order deliberately differs from DOM order.
        const seats = register("seats", {
          valueAsNumber: true,
          required: true,
          min: { value: 1, message: "최소 한 자리" },
          max: { value: 3, message: "최대 세 자리" },
        });
        return (
          <>
            <label>이름<input {...register("profile.name", { required: "이름을 입력하세요" })} /></label>
            <label>자리<input type="number" {...seats} /></label>
            <output>{errors.profile?.name?.type ?? submitError ?? "준비"}</output>
            <button>{isSubmitting ? "저장 중" : "저장"}</button>
            <button type="button" onClick={reset}>복원</button>
            <button type="reset">초기화</button>
          </>
        );
      }}
    </Form>
  );
}

function explanation(field: HTMLElement) {
  expect(field.getAttribute("aria-invalid")).toBe("true");
  const id = field.getAttribute("aria-describedby")!;
  return document.getElementById(id)?.textContent;
}

test("focuses in DOM order, exposes nested errors and restores initial values", async () => {
  const user = userEvent.setup();
  const submit = vi.fn();
  const { container } = render(<StrictMode><Booking onSubmit={submit} /></StrictMode>);
  const name = screen.getByLabelText<HTMLInputElement>("이름");
  const seats = screen.getByLabelText<HTMLInputElement>("자리");
  expect(container.querySelector("form.sc-form.booking")?.getAttribute("aria-busy")).toBe("false");
  expect(name.hasAttribute("aria-invalid")).toBe(false);
  await user.clear(seats);
  await user.click(screen.getByText("저장"));
  await screen.findByText("required");
  expect(document.activeElement).toBe(name);
  expect(explanation(name)).toBe("이름을 입력하세요");
  expect(explanation(seats)).toBe("입력값을 확인해 주세요.");
  expect(submit).not.toHaveBeenCalled();
  await user.type(name, "봄");
  await user.click(screen.getByText("복원"));
  expect(name.value).toBe("");
  expect(seats.value).toBe("1");
  expect(name.hasAttribute("aria-describedby")).toBe(false);
  expect(screen.queryByRole("alert")).toBeNull();
});

test.each([0, 1, 3, 4])("checks inclusive boundaries and typed payload for %i seats", async (count) => {
  const user = userEvent.setup();
  const submit = vi.fn();
  render(<Booking onSubmit={submit} />);
  await user.type(screen.getByLabelText("이름"), "봄");
  const seats = screen.getByLabelText("자리");
  await user.clear(seats);
  await user.type(seats, String(count) + "{Enter}");
  if (count === 0 || count === 4) {
    await screen.findByRole("alert");
    expect(document.activeElement).toBe(seats);
    expect(explanation(seats)).toBe(count === 0 ? "최소 한 자리" : "최대 세 자리");
    expect(submit).not.toHaveBeenCalled();
  } else {
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(submit).toHaveBeenCalledWith({ profile: { name: "봄" }, seats: count });
  }
});

function deferred() {
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => { finish = resolve; });
  return { finish, pending };
}

test("locks immediately, hides rejected details, retries unchanged and resets natively", async () => {
  const user = userEvent.setup();
  const gate = deferred();
  const submit = vi.fn().mockImplementationOnce(async () => {
    await gate.pending;
    throw Error("mock-internal-detail");
  });
  const { container } = render(<Booking onSubmit={submit} />);
  const form = container.querySelector("form")!;
  const name = screen.getByLabelText<HTMLInputElement>("이름");
  await user.type(name, "봄");
  act(() => {
    fireEvent.submit(form);
    fireEvent.submit(form);
  });
  await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
  expect(form.getAttribute("aria-busy")).toBe("true");
  expect(screen.getByText("저장 중").matches(":disabled")).toBe(true);
  fireEvent.reset(form);
  fireEvent.submit(form);
  await act(async () => gate.finish());
  const message = await screen.findByRole("alert");
  expect(message.textContent).toBe("제출하지 못했습니다. 다시 시도해 주세요.");
  expect(screen.getByRole("status").textContent).toBe(message.textContent);
  expect(container.innerHTML).not.toContain("mock-internal-detail");
  expect(submit).toHaveBeenCalledTimes(1);
  expect(name.value).toBe("봄");
  await user.click(screen.getByText("저장"));
  await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
  expect(submit.mock.calls[1]).toEqual(submit.mock.calls[0]);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(name.value).toBe("봄");
  await user.click(screen.getByText("초기화"));
  expect(name.value).toBe("");
});

test("recovers from a synchronous throw without displaying the exception", async () => {
  const user = userEvent.setup();
  const submit = vi.fn(() => { throw Error("test-detail"); });
  render(<Booking onSubmit={submit} />);
  await user.type(screen.getByLabelText("이름"), "봄{Enter}");
  await screen.findByRole("alert");
  expect(document.body.textContent).not.toContain("test-detail");
  await user.click(screen.getByText("초기화"));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("status").textContent).toBe("준비");
});

test("supports a controlled host input, validation, plain text messages and reset", async () => {
  const user = userEvent.setup();
  const submit = vi.fn();
  const markup = "<b>선택하세요</b>";
  render(
    <Form defaultValues={{ color: "" }} onSubmit={submit}>
      {({ control, describe }) => (
        <>
          <Controller
            name="color"
            control={control}
            rules={{ required: markup }}
            render={({ field }) => (
              <select {...field} {...describe(field.name)} aria-label="색">
                <option value="">선택</option>
                <option value="blue">파랑</option>
              </select>
            )}
          />
          <button>저장</button>
          <button type="reset">초기화</button>
        </>
      )}
    </Form>,
  );
  const color = screen.getByLabelText<HTMLSelectElement>("색");
  await user.click(screen.getByText("저장"));
  expect(explanation(color)).toBe(markup);
  expect(document.activeElement).toBe(color);
  expect(screen.getByRole("alert").querySelector("b")).toBeNull();
  await user.selectOptions(color, "blue");
  await user.click(screen.getByText("저장"));
  await waitFor(() => expect(submit).toHaveBeenCalledWith({ color: "blue" }));
  expect(color.hasAttribute("aria-invalid")).toBe(false);
  await user.click(screen.getByText("초기화"));
  expect(color.value).toBe("");
});

test("keeps descriptions distinct for independent forms with the same field names", async () => {
  const user = userEvent.setup();
  render(<><Booking onSubmit={vi.fn()} /><Booking onSubmit={vi.fn()} /></>);
  for (const button of screen.getAllByText("저장")) await user.click(button);
  const names = screen.getAllByLabelText("이름");
  expect(names.map(explanation)).toEqual(["이름을 입력하세요", "이름을 입력하세요"]);
  expect(names[0].getAttribute("aria-describedby")).not.toBe(names[1].getAttribute("aria-describedby"));
});

test("does not start a request after unmount during pending validation", async () => {
  const user = userEvent.setup();
  const gate = deferred();
  const submit = vi.fn();
  const validate = vi.fn(async () => { await gate.pending; return true; });
  const { unmount, container } = render(
    <Form defaultValues={{ item: "a" }} onSubmit={submit}>
      {({ register }) => <><input {...register("item", { validate })} /><button>전송</button></>}
    </Form>,
  );
  await user.click(screen.getByText("전송"));
  fireEvent.submit(container.querySelector("form")!);
  expect(validate).toHaveBeenCalledTimes(1);
  unmount();
  await act(async () => gate.finish());
  expect(submit).not.toHaveBeenCalled();
});

test("keeps the mount defaults across rerenders and skips hidden inputs when focusing", async () => {
  const user = userEvent.setup();
  const submit = vi.fn();
  const view = (title: string) => (
    <Form defaultValues={{ title, querySelectorAll: "", other: "" }} onSubmit={submit}>
      {({ register }) => (
        <>
          <input aria-label="제목" {...register("title")} />
          <input hidden {...register("other", { required: true })} />
          <input aria-label="검색" {...register("querySelectorAll", { required: true })} />
          <button>전송</button>
          <button type="reset">초기화</button>
        </>
      )}
    </Form>
  );
  const { rerender } = render(view("처음"));
  const input = screen.getByLabelText<HTMLInputElement>("제목");
  await user.type(input, " 작성");
  rerender(view("다음"));
  expect(input.value).toBe("처음 작성");
  await user.click(screen.getByText("전송"));
  expect(document.activeElement).toBe(screen.getByLabelText("검색"));
  await user.click(screen.getByText("초기화"));
  expect(input.value).toBe("처음");
});

test("a rejected validator releases the lock and allows a clean retry", async () => {
  const user = userEvent.setup();
  const submit = vi.fn();
  const validate = vi.fn().mockRejectedValueOnce(Error("mock-detail")).mockResolvedValue(true);
  render(
    <Form defaultValues={{ title: "제목" }} onSubmit={submit}>
      {({ register }) => <><input {...register("title", { validate })} /><button>전송</button></>}
    </Form>,
  );
  await user.click(screen.getByText("전송"));
  await screen.findByRole("alert");
  expect(document.body.textContent).not.toContain("mock-detail");
  expect(submit).not.toHaveBeenCalled();
  await user.click(screen.getByText("전송"));
  await waitFor(() => expect(submit).toHaveBeenCalledWith({ title: "제목" }));
  expect(screen.queryByRole("alert")).toBeNull();
});
