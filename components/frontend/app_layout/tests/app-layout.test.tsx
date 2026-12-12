import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppLayout, type AppLayoutProps } from "@shared-components/app-layout";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function viewport(size: "wide" | "narrow") {
  vi.stubGlobal("matchMedia", () => ({
    matches: size === "wide", addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
}

const navigation = [
  { id: "a", label: "홈", href: "#home" },
  { id: "b", label: "작업", href: "/tasks?sort=recent" },
] as const;

test("renders the host slots and leaves selection under host control", async () => {
  viewport("wide");
  const onNavigate = vi.fn();
  const props: AppLayoutProps = {
    navigation, activeId: "a", onNavigate, className: "host theme",
    header: <h1>업무</h1>, sidebar: "내 목록", children: <p>본문</p>,
  };
  const { container, rerender } = render(<AppLayout {...props} />);
  expect(container.querySelector(".host.theme.sc-app-layout")).toBeTruthy();
  expect(screen.getByRole("banner").textContent).toBe("업무");
  expect(screen.getByRole("main").textContent).toBe("본문");
  expect(within(screen.getByRole("complementary")).getByText("내 목록")).toBeTruthy();
  const nav = within(screen.getByRole("navigation", { name: "주 탐색" }));
  const link = nav.getByRole("link", { name: "작업" });
  expect(link.getAttribute("href")).toBe(navigation[1].href);
  const user = userEvent.setup();
  await user.click(link);
  expect(onNavigate.mock.calls).toEqual([["b", navigation[1].href]]);
  expect(nav.getByRole("link", { current: "page" }).textContent).toBe("홈");
  rerender(<AppLayout {...props} activeId="b" />);
  expect(nav.getByRole("link", { current: "page" })).toBe(link);
  rerender(<AppLayout {...props} activeId="missing" />);
  expect(nav.queryByRole("link", { current: "page" })).toBeNull();
});

test("keyboard disclosure, Escape, and navigation return focus to the toggle", async () => {
  viewport("narrow");
  const onNavigate = vi.fn();
  render(<AppLayout navigation={navigation} onNavigate={onNavigate} />);
  const user = userEvent.setup();
  const button = screen.getByRole("button", { name: "메뉴 열기", expanded: false });
  expect(screen.queryByRole("complementary")).toBeNull();
  expect(button.getAttribute("aria-controls")).toBe(screen.getByRole("complementary", { hidden: true }).id);
  await user.tab();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("button", { name: "메뉴 닫기", expanded: true })).toBe(button);
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole("link", { name: "홈" }));
  await user.keyboard("{Escape}");
  expect(button.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(button);
  expect(onNavigate).not.toHaveBeenCalled();
  await user.keyboard(" ");
  await user.tab();
  await user.keyboard("{Enter}");
  expect(onNavigate.mock.calls).toEqual([["a", "#home"]]);
  expect(button.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(button);
});

test("native and modified links keep their default browser action", async () => {
  viewport("wide");
  const onNavigate = vi.fn();
  const { rerender } = render(<AppLayout navigation={navigation} />);
  const user = userEvent.setup();
  const link = screen.getByRole("link", { name: "홈" });
  const prevented: boolean[] = [];
  function inspect(event: MouseEvent) {
    prevented.push(event.defaultPrevented);
    event.preventDefault();
  }
  document.addEventListener("click", inspect);
  try {
    await user.click(link);
    rerender(<AppLayout navigation={navigation} onNavigate={onNavigate} />);
    for (const key of ["Control", "Shift", "Meta", "Alt"]) {
      await user.keyboard(`{${key}>}`);
      await user.click(link);
      await user.keyboard(`{/${key}}`);
    }
    expect(onNavigate).not.toHaveBeenCalled();
    await user.click(link);
    expect(prevented).toEqual([false, false, false, false, false, true]);
  } finally {
    document.removeEventListener("click", inspect);
  }
});

test("respects cancellation by the host before navigation", async () => {
  viewport("wide");
  const onNavigate = vi.fn();
  render(
    <div onClickCapture={event => event.preventDefault()}>
      <AppLayout navigation={navigation} onNavigate={onNavigate} />
    </div>,
  );
  await userEvent.setup().click(screen.getByRole("link", { name: "홈" }));
  expect(onNavigate).not.toHaveBeenCalled();
});

test("empty navigation omits unused landmarks and resets the panel on removal", async () => {
  viewport("narrow");
  const user = userEvent.setup();
  const { rerender } = render(<AppLayout sidebar={0} />);
  expect(screen.queryByRole("navigation")).toBeNull();
  await user.click(screen.getByRole("button"));
  expect(screen.getByRole("complementary").textContent).toBe("0");
  rerender(<AppLayout navigation={[]} sidebar={false}>빈 목록</AppLayout>);
  for (const role of ["button", "navigation", "complementary", "banner"]) {
    expect(screen.queryByRole(role)).toBeNull();
  }
  expect(screen.getByRole("main").textContent).toBe("빈 목록");
  rerender(<AppLayout navigation={navigation} />);
  expect(screen.getByRole("button", { expanded: false })).toBeTruthy();
});

test("independent panels respect Escape consumed by a sidebar control", async () => {
  viewport("narrow");
  const user = userEvent.setup();
  render(<>
    <AppLayout sidebar={<input onKeyDown={event => event.preventDefault()} />} />
    <AppLayout navigation={navigation} />
  </>);
  const [first, second] = screen.getAllByRole("button");
  expect(first.getAttribute("aria-controls")).not.toBe(second.getAttribute("aria-controls"));
  await user.click(first);
  await user.click(screen.getByRole("textbox"));
  await user.keyboard("{Escape}");
  expect(first.getAttribute("aria-expanded")).toBe("true");
  expect(second.getAttribute("aria-expanded")).toBe("false");
  await user.click(first);
  expect(first.getAttribute("aria-expanded")).toBe("false");
});

test("releases the media listener on unmount", () => {
  const addEventListener = vi.fn();
  const removeEventListener = vi.fn();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener, removeEventListener }));
  const { unmount } = render(<AppLayout navigation={navigation} />);
  unmount();
  expect(addEventListener).toHaveBeenCalledWith("change", expect.any(Function));
  expect(removeEventListener.mock.calls).toEqual(addEventListener.mock.calls);
});

test("renders markup as text and allows HTTP(S) links", () => {
  viewport("wide");
  const label = "<img src=x>";
  render(<AppLayout navigation={[{ id: "a", label, href: "https://example.org" }]} />);
  expect(screen.getByRole("link", { name: label })).toBeTruthy();
  expect(document.querySelector("img")).toBeNull();
});

test.each([
  [navigation[0], navigation[0]],
  [{ ...navigation[0], id: " " }],
  [{ ...navigation[0], label: "" }],
  ...["", "http://[", "java\nscript:void(0)", "data:text/html,x", "file:///"].map(
    href => [{ ...navigation[0], href }],
  ),
])("rejects invalid navigation %#", (...items) => {
  expect(() => render(<AppLayout navigation={items} />)).toThrow(TypeError);
});

test("custom content preserves the link name, target, selection and callback", async () => {
  viewport("wide");
  const onNavigate = vi.fn();
  const renderNavigationItem = vi.fn<NonNullable<AppLayoutProps["renderNavigationItem"]>>((item, current) =>
    <strong>{current ? "●" : "○"} {item.label}</strong>);
  const { rerender } = render(
    <AppLayout navigation={navigation} activeId="a" renderNavigationItem={renderNavigationItem}
      onNavigate={onNavigate} panelPlacement="top" />,
  );
  expect(renderNavigationItem.mock.calls).toEqual([[navigation[0], true], [navigation[1], false]]);
  const link = screen.getByRole("link", { name: "홈", current: "page" });
  expect(link.getAttribute("href")).toBe("#home");
  expect(link.textContent).toBe("● 홈");
  await userEvent.setup().click(screen.getByText("● 홈"));
  expect(onNavigate.mock.calls).toEqual([["a", "#home"]]);
  rerender(<AppLayout navigation={navigation} activeId="b" renderNavigationItem={renderNavigationItem} />);
  expect(screen.getByRole("link", { name: "홈" })).toBe(link);
  expect(link.textContent).toBe("○ 홈");
  expect(link.getAttribute("aria-current")).toBeNull();
});

test("changing the breakpoint transfers focus only on crossing and replaces listeners", async () => {
  const queries = new Map(["48rem", "900px", "960px"].map(width => [
    `(min-width: ${width})`,
    { matches: width === "48rem", addEventListener: vi.fn(), removeEventListener: vi.fn() },
  ]));
  vi.stubGlobal("matchMedia", (query: string) => queries.get(query));
  const { rerender, unmount } = render(<AppLayout navigation={navigation} />);
  screen.getByRole("link", { name: "홈" }).focus();
  rerender(<AppLayout navigation={navigation} breakpointPx={900} />);
  const button = screen.getByRole("button", { expanded: false });
  expect(document.activeElement).toBe(button);
  const user = userEvent.setup();
  await user.keyboard("{Enter}");
  await user.tab();
  const link = screen.getByRole("link", { name: "홈" });
  rerender(<AppLayout navigation={navigation} breakpointPx={960} panelPlacement="top" />);
  expect(screen.getByRole("button", { expanded: true })).toBe(button);
  expect(document.activeElement).toBe(link);
  await user.keyboard("{Escape}");
  rerender(<AppLayout navigation={navigation} />);
  expect(document.activeElement).toBe(screen.getByRole("complementary"));
  unmount();
  for (const query of queries.values()) {
    expect(query.addEventListener).toHaveBeenCalled();
    expect(query.removeEventListener.mock.calls).toEqual(query.addEventListener.mock.calls);
  }
});

test.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, "900", null])(
  "rejects invalid breakpoint %# even without a panel", value => {
    expect(() => render(<AppLayout breakpointPx={value as number} />)).toThrow(RangeError);
  },
);

test.each([{ panelPlacement: "bottom" }, { renderNavigationItem: true }])(
  "rejects invalid presentation option %#", option => {
    expect(() => render(<AppLayout {...(option as AppLayoutProps)} />)).toThrow(TypeError);
  },
);

test("rendered link content respects modified clicks and cancellation while open", async () => {
  viewport("narrow");
  const onNavigate = vi.fn();
  let cancelled = false;
  render(
    <div onClickCapture={event => { if (cancelled) event.preventDefault(); }}>
      <AppLayout navigation={navigation} onNavigate={onNavigate} panelPlacement="top"
        renderNavigationItem={({ label }) => <span>→ {label}</span>} />
    </div>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole("button"));
  const content = screen.getByText("→ 홈");
  await user.keyboard("{Control>}");
  await user.click(content);
  await user.keyboard("{/Control}");
  cancelled = true;
  await user.click(content);
  expect(onNavigate).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { expanded: true })).toBeTruthy();
});
