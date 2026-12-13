import { createRoot } from "react-dom/client";
import { App } from "./App";

// The registry verifier serves static assets only. browser.mjs tests real HTTP.
export async function verify() {
  const host = document.getElementById("root")!;
  const root = createRoot(host);
  const find = (selector: string) => host.querySelector<HTMLElement>(selector);
  const button = (text: string) => Array.from(host.querySelectorAll("button"))
    .find(node => node.textContent === text);
  async function until(ready: () => unknown) {
    const deadline = performance.now() + 2000;
    while (!ready()) {
      if (performance.now() > deadline) throw Error("Input did not settle");
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  }

  let checks = 0;
  let attempts = 0;
  let loseResponse!: () => void;
  let withoutEquipment = false;
  root.render(<App service={{
    search: async () => [{ id: "A1", name: "나무 공방" }],
    available: async data => { checks++; return data.room === "A1"; },
    upload: async (file, { attempt }) => ({ attempt, bytes: file.size, sha256: "0".repeat(64) }),
    submit: async data => {
      attempts++;
      withoutEquipment = !data.equipment && data.details === null;
      return new Promise<void>((_, reject) => {
        loseResponse = () => reject(Error("Response lost"));
      });
    },
  }} />);
  await until(() => button("다음"));
  button("다음")!.click();
  await until(() => find('[role="alert"]:focus'));
  find('[role="combobox"]')!.focus();
  await until(() => find('ul:not([hidden]) [role="option"]'));
  find('[role="option"]')!.click();
  await until(() => find('button[aria-label*="나무"]'));
  const open = Array.from(host.querySelectorAll("button")).find(node => node.textContent.includes("사용 기간"))!;
  open.click();
  await until(() => find('[role="grid"]'));
  for (const day of [2, 3]) {
    const cell = find('[role="button"][aria-label*="6월 ' + day + '일"]')!;
    cell.click();
    await until(() => cell.getAttribute("aria-pressed") === "true");
  }
  button("적용")!.click();
  await until(() => !find('[role="grid"]'));
  button("다음")!.click();
  await until(() => find('input[type="file"]'));
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  const transfer = new DataTransfer();
  transfer.items.add(new File(["abc"], "plan.txt", { type: "text/plain" }));
  input.files = transfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await until(() => host.textContent?.includes("수신 완료"));
  button("이전")!.click();
  await until(() => find('[role="combobox"]'));
  if (checks !== 1 || !host.textContent?.includes("나무 공방") || host.textContent.includes("선택 없음")) {
    throw Error("Invalid validation count or lost schedule");
  }
  button("다음")!.click();
  await until(() => host.textContent?.includes("수신 완료"));
  button("다음")!.click();
  await until(() => button("신청 제출"));
  button("신청 제출")!.click();
  await until(() => find('[role="alert"]:focus'));
  if (attempts) throw Error("Submitted before confirmation");
  find('input[type="checkbox"]')!.click();
  await until(() => !find('[role="alert"]'));
  const focused: string[] = [];
  function track(event: FocusEvent) {
    if (event.target instanceof HTMLHeadingElement) focused.push(event.target.innerText);
  }
  host.addEventListener("focusin", track);
  button("신청 제출")!.click();
  await until(() => focused[0] === "제출 중");
  loseResponse();
  await until(() => find("h2:focus")?.textContent?.includes("접수 여부를 확인할 수 없습니다"));
  host.removeEventListener("focusin", track);
  if (focused[0] !== "제출 중" || !focused[1]?.includes("접수 여부")) throw Error("Missing result focus");
  if (!withoutEquipment || attempts !== 1 || button("신청 제출")) {
    throw Error("Unexpected submission data or retry");
  }
}
