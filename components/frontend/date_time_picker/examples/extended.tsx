import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { DateTimePicker, type DateTimePickerProps } from "@shared-components/date-time-picker";

export const custom = {
  className: "trip",
  renderDay: ({ date, selected }) => <strong>{date.slice(-2)}{selected && "·"}</strong>,
  renderButton: ({ action }) => action === "apply" ? <b>Confirm trip</b> :
    <span aria-hidden="true">{{ open: "▾", clear: "×", cancel: "↩", previous: "‹", next: "›" }[action]}</span>,
  renderLayout: ({ picker, actions }) => <section>{actions}<hr />{picker}</section>,
} satisfies Partial<DateTimePickerProps>;

function Period() {
  const [value, setValue] = useState<{ start: string; end: string } | null>(null);
  return (
    <DateTimePicker {...custom} mode="range" locale="en-US" label="Trip" value={value}
      min="2024-02-28" max="2024-02-29" onChange={setValue}
      format={({ start, end }) => start + " / " + end} />
  );
}

export async function verify() {
  const root = createRoot(document.getElementById("root")!);
  flushSync(() => root.render(<Period />));
  const open = document.querySelector<HTMLButtonElement>("button")!;
  flushSync(() => open.click());
  for (const day of [28, 29]) {
    const cell = document.querySelector<HTMLElement>('[aria-label*="February ' + day + ', 2024"] strong')!;
    flushSync(() => cell.parentElement!.click());
  }
  const apply = document.querySelector<HTMLButtonElement>('button[aria-label="Apply"]')!;
  flushSync(() => apply.click());
  if (!open.textContent?.includes("2024-02-28 / 2024-02-29") || document.activeElement !== open) {
    throw Error("Range selection failed");
  }
}
