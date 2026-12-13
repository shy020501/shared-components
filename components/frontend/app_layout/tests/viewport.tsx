import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { AppLayout } from "@shared-components/app-layout";

const long = "LongContent".repeat(80);
const navigation = [
  { id: "inbox", label: "수신함", href: "#inbox" },
  { id: "sent", label: "보낸 편지함", href: "#sent" },
  { id: "long", label: long, href: "#long" },
];

function Mail() {
  const [active, setActive] = useState("inbox");
  const [events, setEvents] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  if (location.search === "?top") {
    return (
      <AppLayout
        header={<a href="#top">맨 위</a>}
        sidebar={<button>보조 작업</button>}
        navigation={navigation}
        activeId={active}
        panelPlacement="top"
        breakpointPx={900}
        renderNavigationItem={({ label }, current) => <strong>{current ? "● " : "○ "}{label}</strong>}
        onNavigate={id => {
          flushSync(() => {
            setActive(id);
            setEvents(count => count + 1);
          });
          heading.current?.focus();
        }}
      >
        <h1 ref={heading} tabIndex={-1}>{active} {events}</h1>
        <button>본문 작업</button>
      </AppLayout>
    );
  }
  if (location.search === "?native") {
    return (
      <AppLayout
        header={<a href="#top">맨 위</a>}
        sidebar={<button>보조 작업</button>}
        navigation={[{ id: "fragment", label: "본문 이동", href: "#fragment" }]}
      >
        <h2 id="fragment" tabIndex={-1}>목적지</h2>
        <button>본문 작업</button>
      </AppLayout>
    );
  }
  const empty = location.search === "?empty";
  return (
    <AppLayout
      header={long}
      sidebar={!empty && long}
      navigation={empty ? [] : navigation}
      activeId={active}
      onNavigate={id => {
        setEvents(count => count + 1);
        setActive(id);
      }}
      className="mail"
    >
      <output>{active} {events}</output>
      <p>{long}</p>
      <pre>{long}</pre>
    </AppLayout>
  );
}

const host = document.getElementById("root")!;
host.style.setProperty("--sc-app-layout-gap", "12px");
host.style.setProperty("--sc-app-layout-sidebar-width", "192px");
host.style.setProperty("--sc-app-layout-active-color", "rgb(12, 34, 56)");
host.style.setProperty("--sc-app-layout-active-background", "rgb(210, 220, 230)");
host.style.setProperty("--sc-app-layout-color", "rgb(24, 36, 48)");
host.style.setProperty("--sc-app-layout-background", "rgb(250, 251, 252)");
if (location.search === "?top") {
  host.style.setProperty("--sc-app-layout-nav-gap", "8px");
  host.style.setProperty("--sc-app-layout-link-padding", "14px");
  host.style.setProperty("--sc-app-layout-toggle-padding", "10px");
}
createRoot(host).render(<Mail />);
