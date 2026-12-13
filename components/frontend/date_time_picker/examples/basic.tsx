import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { DateTimePicker } from "@shared-components/date-time-picker";
import { verify as verifyExtended } from "./extended";

function Departure() {
  const [date, setDate] = useState<string | null>("2024-02-28");
  const [time, setTime] = useState<string | null>("09:30");
  return <>
    <DateTimePicker label="출발일" value={date} onChange={setDate} />
    <DateTimePicker mode="time" label="출발 시각" value={time} onChange={setTime} />
    <output>{date} {time}</output>
  </>;
}

export async function verify() {
  const root = createRoot(document.getElementById("root")!);
  flushSync(() => root.render(<Departure />));
  const [open, clock] = document.querySelectorAll("button");
  flushSync(() => open.click());
  const leap = document.querySelector<HTMLElement>('[role="button"][aria-label*="2월 29일"]')!;
  flushSync(() => leap.click());
  const apply = () => document.querySelector<HTMLButtonElement>('button[aria-label="적용"]')!.click();
  flushSync(apply);
  flushSync(() => clock.click());
  const input = document.querySelector("input")!;
  flushSync(() => {
    input.value = "12:34";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  flushSync(apply);
  if (document.querySelector("output")!.textContent !== "2024-02-29 12:34") throw Error("Departure");
  root.unmount();
  await verifyExtended();
}
