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
