import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Counter, type CounterProps } from "@shared-components/sample";

export async function verify() {
  const props: CounterProps = { label: "Count" };
  const root = createRoot(document.getElementById("root")!);
  flushSync(() => root.render(<Counter {...props} />));
  const button = document.querySelector("button")!;
  flushSync(() => button.click());
  const style = getComputedStyle(button);
  if (button.textContent !== "Count 1" || style.paddingLeft !== "24px") throw Error("counter");
  const image = new Image();
  image.src = style.backgroundImage.slice(5, -2);
  await image.decode();
}
