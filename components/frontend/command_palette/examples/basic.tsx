import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { CommandPalette } from "@shared-components/command-palette";
import { grouped } from "./extended";

export async function verify() {
  const host = document.getElementById("root")!;
  const root = createRoot(host);
  let calls = 0;
  const run = () => { calls++; };
  const commands = [{ id: "top", label: "맨 위", keywords: ["시작"], run }];
  flushSync(() => root.render(<CommandPalette commands={commands} />));
  const trigger = host.querySelector("button")!;
  flushSync(() => trigger.click());
  const input = host.querySelector("input")!;
  if (document.activeElement !== input || !host.querySelector("dialog:modal")) throw Error("focus");
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await new Promise(requestAnimationFrame);
  if (calls !== 1 || document.activeElement !== trigger) throw Error("execution");
  flushSync(() => root.render(<CommandPalette {...grouped} />));
  flushSync(() => trigger.click());
  if (!host.textContent?.includes("이동 (2)") || !host.querySelector('[role="option"] small')) {
    throw Error("group layout");
  }
  flushSync(() => host.querySelector<HTMLButtonElement>("dialog button")!.click());
  flushSync(() => root.render(<CommandPalette commands={commands} />));
}
