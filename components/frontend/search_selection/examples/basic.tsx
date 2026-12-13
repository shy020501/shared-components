import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { SearchSelection } from "@shared-components/search-selection";
import { Extended } from "./extended";

function Pick() {
  const [value, setValue] = useState<string[]>([]);
  return <SearchSelection label="팀" items={["기획", "개발"]} getId={x => x}
    getLabel={x => x} value={value} onChange={setValue} />;
}

export async function verify() {
  const host = document.getElementById("root")!;
  const root = createRoot(host);
  flushSync(() => root.render(<>
    <section><Pick /></section>
    <section><Extended mode="slots" /></section>
    <section><Extended mode="cards" /></section>
  </>));
  for (const [index, section] of Array.from(host.children).entries()) {
    const input = section.querySelector("input")!;
    flushSync(() => input.focus());
    while (!section.querySelector('[role="option"]')) {
      if (!section.querySelector('[aria-busy="true"]')) throw Error("missing options");
      await new Promise(requestAnimationFrame);
    }
    const first = section.querySelector<HTMLElement>('[role="option"]')!;
    flushSync(() => first.click());
    const expected = ["기획 제거", "#기획 제거", "#기획 삭제"][index];
    if (section.querySelector("button")?.getAttribute("aria-label") !== expected || document.activeElement !== input) {
      throw Error("selection or focus");
    }
  }
}
