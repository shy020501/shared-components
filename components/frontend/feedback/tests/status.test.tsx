import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Alert, Loading, EmptyState } from "@shared-components/feedback";

afterEach(cleanup);

test("alert distinguishes errors from polite updates and renders text or children", () => {
  const { rerender } = render(<Alert>안내</Alert>);
  expect(screen.getByRole("status").dataset.tone).toBe("info");
  rerender(<Alert tone="warning"><strong>주의</strong></Alert>);
  expect(screen.getByRole("status").querySelector("strong")?.textContent).toBe("주의");
  rerender(<Alert tone="error" className="issue">{"<script>example</script>"}</Alert>);
  const error = screen.getByRole("alert");
  expect(error.classList.contains("issue")).toBe(true);
  expect(error.textContent).toBe("<script>example</script>");
  expect(error.querySelector("script")).toBeNull();
});

test("loading uses visible status text with a decorative spinner", () => {
  const { rerender } = render(<Loading />);
  expect(screen.getByRole("status").textContent).toBe("불러오는 중");
  rerender(<Loading label="검색 중" className="progress" />);
  const status = screen.getByRole("status");
  expect(status.classList.contains("progress")).toBe(true);
  expect(status.textContent).toBe("검색 중");
  expect(status.querySelector("[aria-hidden=true]")).toBeTruthy();
});

test("empty status excludes the host action and allows keyboard retry", async () => {
  const retry = vi.fn();
  const user = userEvent.setup();
  const { rerender } = render(<EmptyState title="비어 있음" />);
  expect(screen.queryByRole("button")).toBeNull();
  rerender(<EmptyState title="<b>없음</b>" className="empty"
    action={<button onClick={retry}>재시도</button>} />);
  expect(screen.getByRole("status").textContent).toBe("<b>없음</b>");
  expect(screen.getByRole("button").closest(".empty")).toBeTruthy();
  await user.tab();
  await user.keyboard("{Enter}");
  expect(retry).toHaveBeenCalledOnce();
});
