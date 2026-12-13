import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Workspace } from "./Workspace";

// The shared static verifier bundles the actual host and its six public imports.
export async function verify() {
  const host = document.getElementById("root")!;
  const root = createRoot(host);
  flushSync(() => root.render(<Workspace />));
  const memo = host.querySelector<HTMLElement>('[role=treeitem][aria-label="초안.txt"]');
  const handle = host.querySelector('[aria-label="표지.png 이동"]');
  if (host.querySelectorAll("article").length !== 3 || host.querySelector("article button")) {
    throw Error("Expected three noninteractive cards");
  }
  if (!memo || !handle || !host.querySelector('[role=separator]') ||
      !host.querySelector('[aria-haspopup=dialog]') || !host.querySelector("img")) {
    throw Error("Incomplete workspace");
  }
  flushSync(() => memo.click());
  if (new URL(location.href).searchParams.get("asset") !== "memo" ||
      !host.textContent?.includes("이 형식은 미리보기를 지원하지 않습니다.") ||
      !host.querySelector(".summary")?.textContent?.includes("초안.txt")) {
    throw Error("Selection, fallback and URL subscribers disagree");
  }
}
