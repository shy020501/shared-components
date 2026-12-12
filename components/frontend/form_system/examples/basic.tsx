import type { ComponentProps } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Controller } from "react-hook-form";
import { Form, type FormProps } from "@shared-components/form-system";

type Booking = { name: string; slot: string };

function TimePicker(props: ComponentProps<"select">) {
  return (
    <label>
      시간
      <select {...props}>
        <option value="">시간 선택</option>
        <option value="morning">오전</option>
        <option value="afternoon">오후</option>
      </select>
    </label>
  );
}

function BookingForm({ onSubmit }: Pick<FormProps<Booking>, "onSubmit">) {
  return (
    <Form<Booking> defaultValues={{ name: "", slot: "" }} onSubmit={onSubmit} className="booking">
      {({ register, control, describe, isSubmitting }) => (
        <>
          <label>
            예약자
            <input
              {...register("name", { required: "예약자를 입력하세요." })}
              {...describe("name", "booking-help")}
            />
          </label>
          <span id="booking-help">예약 확인에 사용할 이름입니다.</span>
          <Controller
            name="slot"
            control={control}
            rules={{ required: "시간을 선택하세요." }}
            render={({ field }) => <TimePicker {...field} {...describe(field.name)} />}
          />
          <button type="submit">{isSubmitting ? "예약 중" : "예약"}</button>
          <button type="reset">초기화</button>
        </>
      )}
    </Form>
  );
}

async function until(condition: () => boolean) {
  const deadline = performance.now() + 2000;
  while (!condition()) {
    if (performance.now() > deadline) throw Error("Form state did not settle");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function checkDescription(input: HTMLElement, expected: string) {
  const id = input.getAttribute("aria-describedby")?.split(" ").at(-1);
  if (!id || input.getAttribute("aria-invalid") !== "true" ||
      document.getElementById(id)?.textContent !== expected) {
    throw Error("Missing error description");
  }
}

export async function verify() {
  const host = document.getElementById("root")!;
  const root = createRoot(host);
  const requests: Booking[] = [];
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const submit = async (values: Booking) => {
    requests.push(values);
    if (requests.length === 1) {
      await pending;
      throw Error("Simulated failure");
    }
  };
  let reservedCalls = 0;
  flushSync(() => root.render(
    <Form key="reserved" defaultValues={{ root: "" }} onSubmit={() => { reservedCalls++; }}>
      {({ register }) => <input {...register("root", { required: true })} />}
    </Form>,
  ));
  host.querySelector("form")!.requestSubmit();
  await until(() => !!host.querySelector('[role="alert"]'));
  if (reservedCalls || !host.textContent?.includes("root")) throw Error("Reserved field submitted");

  // A Controller can bypass both register and describe. RHF may drop the
  // invalid key entirely, so the mounted input name must also be checked.
  for (const path of ["nested.'constructor'", 'nested["constructor"]', "nested[_f]"]) {
    flushSync(() => root.render(
      <Form<Record<string, string>> key={path} defaultValues={{}} onSubmit={() => { reservedCalls++; }}>
        {({ control }) => (
          <Controller
            name={path}
            control={control}
            defaultValue=""
            rules={{ required: true }}
            render={({ field }) => <input {...field} />}
          />
        )}
      </Form>,
    ));
    host.querySelector("form")!.requestSubmit();
    await until(() => !!host.querySelector('[role="alert"]'));
    if (reservedCalls || !host.textContent?.includes("필드 경로")) throw Error("Invalid path submitted");
  }

  flushSync(() => root.render(<BookingForm onSubmit={submit} />));

  const form = host.querySelector<HTMLFormElement>("form.booking")!;
  const name = form.querySelector("input")!;
  const slot = form.querySelector("select")!;
  const save = form.querySelector("button")!;
  form.style.setProperty("--sc-form-gap", "12px");
  if (getComputedStyle(form.querySelector("fieldset")!).rowGap !== "12px" ||
      !name.getClientRects().length) throw Error("Missing form styles or input");

  // Simulate an independent host error before the registered fields.
  const detail = document.createElement("input");
  detail.setAttribute("aria-invalid", "true");
  detail.setAttribute("aria-describedby", "booking-help");
  form.querySelector("fieldset")!.prepend(detail);
  save.click();
  await until(() => document.activeElement === name);
  if (!name.getAttribute("aria-describedby")?.startsWith("booking-help ")) {
    throw Error("Help disconnected on failure");
  }
  checkDescription(name, "예약자를 입력하세요.");
  checkDescription(slot, "시간을 선택하세요.");
  if (requests.length) throw Error("Invalid submission");

  // Dispatch input through the browser setter so React observes the edit.
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  setter.call(name, "봄");
  name.dispatchEvent(new Event("input", { bubbles: true }));
  slot.value = "morning";
  slot.dispatchEvent(new Event("change", { bubbles: true }));
  form.requestSubmit();
  form.requestSubmit();
  await until(() => requests.length > 0 && save.matches(":disabled"));
  if (form.getAttribute("aria-busy") !== "true") throw Error("Missing busy state");
  form.requestSubmit();
  form.reset();
  release();
  await until(() => !save.matches(":disabled") && !!form.querySelector('[role="alert"]'));
  if (requests.length !== 1 || name.value !== "봄" || slot.value !== "morning" ||
      name.hasAttribute("aria-invalid") || slot.hasAttribute("aria-describedby")) {
    throw Error("Failed submission did not preserve the input");
  }

  save.click();
  await until(() => requests.length === 2 && form.getAttribute("aria-busy") === "false");
  if (document.activeElement === detail || form.querySelector('[role="alert"]') ||
      requests.some((data) => data.name !== "봄" || data.slot !== "morning")) {
    throw Error("Retry did not submit the expected values");
  }
  detail.remove();
  form.querySelector<HTMLButtonElement>('button[type="reset"]')!.click();
  await until(() => name.value === "" && slot.value === "");
  if (name.getAttribute("aria-describedby") !== "booking-help") throw Error("Help lost on reset");
}
