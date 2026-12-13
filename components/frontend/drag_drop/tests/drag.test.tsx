import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DragDrop, type DragDropProps } from "@shared-components/drag-drop";

afterEach(cleanup);

const groups = [{ id: "a", items: ["a", "__proto__", "<b>safe</b>"] }, { id: "b", items: [] }];
const props: DragDropProps = { groups, onDrop: () => {} };

it.each([
  { messages: null }, { messages: [] }, { messages: { empty: " " } },
  { messages: { handle: 1 } }, { messages: { button: true } }, { messages: { move: null } },
  { groups: null }, { groups: [null] }, { groups: [{ id: "", items: [] }] },
  { groups: [{ id: 1, items: [] }] }, { groups: [groups[1], groups[1]] },
  { groups: [{ id: "c", items: "" }] }, { groups: [{ id: "c", items: [" "] }] },
  { groups: [{ id: "c", items: [1] }] }, { groups: [{ id: "c", items: ["a", "a"] }] },
  { groups: [groups[0], { id: "c", items: ["a"] }] }, { onDrop: null },
  { canMove: true }, { onStart: 0 }, { onMove: false }, { onCancel: null },
  { renderItem: 1 }, { renderHandle: "" }, { renderOverlay: {} }, { className: [] },
])("rejects malformed configuration %#", invalid => {
  const input = { ...props, ...invalid } as unknown as DragDropProps;
  expect(() => render(<DragDrop {...input} />)).toThrow(TypeError);
});

it("keeps item/group namespaces separate, escapes text and owns button semantics", async () => {
  const user = userEvent.setup();
  const onStart = vi.fn();
  const { container } = render(<DragDrop {...props} onStart={onStart} />);
  expect(screen.getAllByRole("list")).toHaveLength(2);
  expect(screen.getByText("빈 그룹")).toBeTruthy();
  expect(screen.getByText("<b>safe</b>")).toBeTruthy();
  expect(container.querySelector("b")).toBeNull();
  const button = screen.getByRole("button", { name: "a 이동" });
  await user.tab();
  expect(document.activeElement).toBe(button);
  expect(button.getAttribute("type")).toBe("button");
  expect(button.getAttribute("aria-pressed")).toBe("false");
  expect(document.getElementById(button.getAttribute("aria-describedby")!)?.textContent).toContain("Space");
  fireEvent.keyDown(button, { code: "Space", key: " ", isComposing: true });
  await user.keyboard("{ArrowDown}{Escape}");
  expect(onStart).not.toHaveBeenCalled();
});

it("passes original positions to content slots and updates only from props", () => {
  const renderItem: DragDropProps["renderItem"] = ({ position, itemId, dragging }) =>
    <span>{position.groupId}/{position.index}/{itemId}/{String(dragging)}</span>;
  const renderHandle: DragDropProps["renderHandle"] = ({ position }) => <i>{position.index}</i>;
  const { rerender, container } = render(<DragDrop {...props} renderItem={renderItem}
    renderHandle={renderHandle} className="custom" />);
  expect(container.firstElementChild?.classList.contains("custom")).toBe(true);
  expect(screen.getByText("a/1/__proto__/false")).toBeTruthy();
  expect(screen.getByRole("button", { name: "__proto__ 이동" }).textContent).toBe("1");
  rerender(<DragDrop {...props} groups={[]} />);
  expect(screen.queryByRole("button")).toBeNull();
});

it("preserves non-empty accessible labels and Korean defaults on partial translation", () => {
  render(<DragDrop {...props} messages={{ button: "Move", handle: () => " " }} />);
  expect(screen.getByRole("button", { name: "a Move" }).textContent).toBe("Move");
  expect(screen.getByText("빈 그룹")).toBeTruthy();
  expect(screen.getByText(/Space 시작/)).toBeTruthy();
});
