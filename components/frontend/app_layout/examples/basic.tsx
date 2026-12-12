import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { AppLayout, type AppLayoutProps } from "@shared-components/app-layout";

const navigation = [
  { id: "today", label: "오늘", href: "#today" },
  { id: "week", label: "이번 주", href: "#week" },
] as const;

function Schedule() {
  const [activeId, setActiveId] = useState("today");
  const props: AppLayoutProps = {
    header: <h1>일정</h1>,
    sidebar: <p>개인 캘린더</p>,
    navigation,
    activeId,
    onNavigate: setActiveId,
    className: "schedule",
  };
  return (
    <AppLayout {...props}>
      <h2>{activeId === "today" ? "오늘 할 일" : "이번 주 할 일"}</h2>
    </AppLayout>
  );
}

export async function verify() {
  const host = document.getElementById("root");
  if (!host) throw Error("Missing #root");
  const root = createRoot(host);
  flushSync(() => root.render(<Schedule />));
  const layout = host.querySelector<HTMLElement>(".schedule")!;
  const toggle = layout.querySelector("button")!;
  const panel = layout.querySelector("aside")!;
  const week = layout.querySelector<HTMLAnchorElement>('a[href="#week"]')!;
  const narrow = matchMedia("(width < 48rem)").matches;
  if (getComputedStyle(layout).display !== "grid" ||
      Boolean(toggle.offsetWidth) !== narrow || Boolean(panel.offsetWidth) === narrow ||
      !layout.querySelector('a[href="#today"][aria-current="page"]')) {
    throw Error("Unexpected initial layout");
  }
  if (narrow) flushSync(() => toggle.click());
  if (!week.offsetWidth) throw Error("Link is hidden");
  const previousURL = location.href;
  flushSync(() => week.click());
  if (location.href !== previousURL || week.getAttribute("aria-current") !== "page" ||
      layout.querySelector("main h2")?.textContent !== "이번 주 할 일" ||
      (narrow && panel.offsetWidth)) {
    throw Error("Navigation failed");
  }
}
