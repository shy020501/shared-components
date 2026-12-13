import { useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { AppLayout, type AppLayoutProps } from "@shared-components/app-layout";

const navigation = [
  { id: "today", label: "오늘", href: "#today" },
  { id: "week", label: "이번 주", href: "#week" },
] as const;

function Schedule({ planner }: { planner: boolean }) {
  const [activeId, setActiveId] = useState("today");
  const props: AppLayoutProps = {
    header: <h1>일정</h1>,
    sidebar: <p>개인 캘린더</p>,
    navigation,
    activeId,
    onNavigate: setActiveId,
    className: "schedule",
  };
  const title = activeId === "today" ? "오늘 할 일" : "이번 주 할 일";
  if (!planner) return <AppLayout {...props}><h2>{title}</h2></AppLayout>;

  return (
    <div style={{
      "--sc-app-layout-active-background": "#d9f8ed",
      "--sc-app-layout-active-color": "#114233",
      "--sc-app-layout-gap": "1.5rem",
      "--sc-app-layout-nav-gap": "0.5rem",
      "--sc-app-layout-link-padding": "0.75rem 1rem",
    } as CSSProperties}>
      <AppLayout
        {...props}
        panelPlacement="top"
        breakpointPx={900}
        header={<h1>팀 일정 <small>기획실</small></h1>}
        sidebar={<a href="#tasks">할 일로 이동</a>}
        renderNavigationItem={({ label }, current) => (
          <strong><span aria-hidden="true">{current ? "● " : "○ "}</span>{label}</strong>
        )}
      >
        <section id="tasks">
          <h2>{title}</h2>
          <ul><li>회의 준비</li>{activeId === "week" && <li>주간 회고</li>}</ul>
        </section>
      </AppLayout>
    </div>
  );
}

export async function verify() {
  const host = document.getElementById("root");
  if (!host) throw Error("Missing #root");
  const root = createRoot(host);
  const showPlanner = location.search === "?planner";
  for (const planner of [!showPlanner, showPlanner]) {
    flushSync(() => root.render(<Schedule key={String(planner)} planner={planner} />));
    const layout = host.querySelector<HTMLElement>(".schedule")!;
    const toggle = layout.querySelector("button")!;
    const panel = layout.querySelector("aside")!;
    const week = layout.querySelector<HTMLAnchorElement>('a[href="#week"]')!;
    const narrow = matchMedia(planner ? "(width < 900px)" : "(width < 48rem)").matches;
    if (getComputedStyle(layout).display !== "grid" ||
        Boolean(toggle.offsetWidth) !== narrow || Boolean(panel.offsetWidth) === narrow ||
        !layout.querySelector('a[href="#today"][aria-current="page"]')) {
      throw Error("Unexpected initial layout");
    }
    if (narrow) flushSync(() => toggle.click());
    if (!week.offsetWidth) throw Error("Link is hidden");
    if (planner && (week.getAttribute("aria-label") !== "이번 주" ||
        (!narrow && panel.getBoundingClientRect().bottom >= layout.querySelector("main")!.getBoundingClientRect().top))) {
      throw Error("Unexpected planner layout");
    }
    const previousURL = location.href;
    flushSync(() => week.click());
    if (location.href !== previousURL || week.getAttribute("aria-current") !== "page" ||
        layout.querySelector("h2")?.textContent !== "이번 주 할 일" ||
        (planner && (!week.textContent?.includes("●") || !host.textContent?.includes("주간 회고"))) ||
        (narrow && panel.offsetWidth)) {
      throw Error("Navigation failed");
    }
  }
}
