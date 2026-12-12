import { useId, type ComponentProps } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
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

export function BookingForm({ onSubmit }: Pick<FormProps<Booking>, "onSubmit">) {
  const helpId = useId();
  return (
    <Form<Booking> defaultValues={{ name: "", slot: "" }} onSubmit={onSubmit} className="booking">
      {({ register, control, describe, isSubmitting }) => (
        <>
          <label>
            예약자
            <input
              {...register("name", { required: "예약자를 입력하세요." })}
              {...describe("name", helpId)}
            />
          </label>
          <span id={helpId}>예약 확인에 사용할 이름입니다.</span>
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

type DeskBooking = { profile: { name: string }; slot: string };

export function DeskForm({ onSubmit }: Pick<FormProps<DeskBooking>, "onSubmit">) {
  const nameId = useId();
  const slotId = useId();
  const helpId = useId();
  return (
    <Form<DeskBooking> defaultValues={{ profile: { name: "" }, slot: "" }} onSubmit={onSubmit}>
      {({ register, control, describe, errors, isSubmitting, submitError, reset }) => (
        <>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "1rem" }}>
            <div>
              <label htmlFor={nameId}>예약자</label>
              <input
                id={nameId}
                {...register("profile.name", { required: "예약자를 입력하세요." })}
                {...describe("profile.name", helpId)}
              />
              <div id={helpId}>예약 확인에 사용할 이름입니다.</div>
            </div>
            <Controller
              name="slot"
              control={control}
              rules={{ required: "시간을 선택하세요." }}
              render={({ field }) => <TimePicker id={slotId} {...field} {...describe(field.name)} />}
            />
          </div>
          {(errors.profile?.name || errors.slot) && (
            <div role="group" aria-label="수정할 항목">
              {errors.profile?.name && (
                <button type="button" onClick={() => document.getElementById(nameId)?.focus()}>
                  예약자 수정
                </button>
              )}
              {errors.slot && (
                <button type="button" onClick={() => document.getElementById(slotId)?.focus()}>
                  시간 수정
                </button>
              )}
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <button type="button" onClick={reset}>초기화</button>
            <button type="submit">
              {isSubmitting ? "접수 중" : submitError ? "다시 접수" : "예약 접수"}
            </button>
          </div>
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

  await checkBooking(host, root, "basic");
  await checkBooking(host, root, "desk");
}

async function checkBooking(host: HTMLElement, root: Root, layout: "basic" | "desk") {
  const desk = layout === "desk";
  const requests: Booking[] = [];
  const count = () => requests.length;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const submit = async (values: Booking) => {
    requests.push(values);
    if (count() === 1) {
      await pending;
      throw Error("Simulated failure");
    }
  };
  flushSync(() => root.render(desk
    ? <DeskForm onSubmit={({ profile, slot }) => submit({ name: profile.name, slot })} />
    : <BookingForm onSubmit={submit} />
  ));

  const form = host.querySelector("form")!;
  const name = form.querySelector("input")!;
  const slot = form.querySelector("select")!;
  const save = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const reset = form.querySelector<HTMLButtonElement>(desk ? 'button[type="button"]' : 'button[type="reset"]')!;
  const submitLabel = () => save.textContent;
  const help = name.getAttribute("aria-describedby");
  if (!help || document.getElementById(help)?.textContent !== "예약 확인에 사용할 이름입니다." ||
      !name.getClientRects().length) {
    throw Error("Missing help or input");
  }
  if (desk) {
    if (form.clientWidth >= 600 &&
        (slot.getBoundingClientRect().left < name.getBoundingClientRect().right ||
         save.getBoundingClientRect().left < reset.getBoundingClientRect().right)) {
      throw Error("Expected side-by-side fields and actions");
    }
  } else {
    form.style.setProperty("--sc-form-gap", "12px");
    const gap = document.getElementById(help)!.getBoundingClientRect().top -
      name.labels![0].getBoundingClientRect().bottom;
    if (!form.classList.contains("booking") || gap !== 12) throw Error("Missing form styles");
  }

  // Simulate an independent host error before the registered fields.
  const detail = document.createElement("input");
  detail.setAttribute("aria-invalid", "true");
  detail.setAttribute("aria-describedby", help);
  name.labels![0].before(detail);
  save.click();
  await until(() => document.activeElement === name);
  if (!name.getAttribute("aria-describedby")?.startsWith(help + " ")) {
    throw Error("Help disconnected on failure");
  }
  checkDescription(name, "예약자를 입력하세요.");
  checkDescription(slot, "시간을 선택하세요.");
  const alerts = form.querySelectorAll('[role="alert"]');
  if (count() || alerts.length !== 1 ||
      ["예약자를 입력하세요.", "시간을 선택하세요."].some((message) =>
        !alerts[0].textContent?.includes(message) || form.textContent?.split(message).length !== 2)) {
    throw Error("Invalid submission or missing error summary");
  }
  if (desk) {
    const edits = form.querySelectorAll<HTMLButtonElement>('[aria-label="수정할 항목"] button');
    if (edits.length !== 2) throw Error("Missing error actions");
    edits[1].click();
    if (document.activeElement !== slot) throw Error("Time picker lost focus");
    edits[0].click();
    if (document.activeElement !== name) throw Error("Name lost focus");
  }

  // Dispatch input through the browser setter so React observes the edit.
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  setter.call(name, "봄");
  name.dispatchEvent(new Event("input", { bubbles: true }));
  slot.value = "morning";
  slot.dispatchEvent(new Event("change", { bubbles: true }));
  form.requestSubmit();
  form.requestSubmit();
  await until(() => count() > 0 && save.matches(":disabled"));
  if (form.getAttribute("aria-busy") !== "true" || !reset.matches(":disabled") ||
      submitLabel() !== (desk ? "접수 중" : "예약 중")) throw Error("Missing busy state");
  form.requestSubmit();
  form.reset();
  release();
  await until(() => !save.matches(":disabled") && !!form.querySelector('[role="alert"]'));
  if (count() !== 1 || name.value !== "봄" || slot.value !== "morning" ||
      name.hasAttribute("aria-invalid") || slot.hasAttribute("aria-describedby") ||
      form.querySelector('[aria-label="수정할 항목"]') ||
      form.querySelector('[role="alert"]')?.textContent !== "제출하지 못했습니다. 다시 시도해 주세요." ||
      submitLabel() !== (desk ? "다시 접수" : "예약")) {
    throw Error("Failed submission did not preserve the input");
  }

  save.click();
  await until(() => count() === 2 && form.getAttribute("aria-busy") === "false");
  if (document.activeElement === detail || form.querySelector('[role="alert"]') ||
      requests.some((data) => data.name !== "봄" || data.slot !== "morning")) {
    throw Error("Retry did not submit the expected values");
  }
  detail.remove();
  reset.click();
  await until(() => name.value === "" && slot.value === "");
  if (name.getAttribute("aria-describedby") !== help) throw Error("Help lost on reset");
  save.click();
  await until(() => document.activeElement === name);
  reset.click();
  await until(() => !form.querySelector('[role="alert"]'));
  if (name.getAttribute("aria-describedby") !== help || slot.hasAttribute("aria-describedby") ||
      form.querySelector('[aria-label="수정할 항목"]') || count() !== 2) {
    throw Error("Reset did not clear validation state");
  }
}
