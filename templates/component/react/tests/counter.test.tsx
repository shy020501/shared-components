import { expect, test } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Counter, type CounterProps } from "@shared-components/sample";

test("counts clicks", async () => {
  const props: CounterProps = { label: "Count" };
  render(<Counter {...props} />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Count 0" }));
  expect(screen.getByRole("button", { name: "Count 1" })).toBeTruthy();
});
