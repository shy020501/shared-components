import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DateTimePicker, type DateTimePickerProps } from "@shared-components/date-time-picker";
import { custom } from "./layout";

afterEach(cleanup);
const label = "Trip";
const first = "2024-02-28";
const last = "2024-03-01";
const leap = "2024-02-29";
const range = { start: first, end: last };
const props = { label, value: first, locale: "en-US", onChange: vi.fn() } as const;
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const open = () => button(/^Trip · .*Open$/);
const apply = () => button(/Apply$/);

test.each([null, "", "2023-02-29", "2024-02-30", "2024-04-31", "2024-02-01T00:00:00Z",
  "0000-01-01", "24:00", "9:30", "09:60", "09:00:00", "12:00Z", 0, {}, []])(
  "rejects malformed fields and bounds %j", value => {
    const mode = typeof value === "string" && value.includes(":") ? "time" : "date";
    const wrong = value as string;
    expect(() => render(<DateTimePicker {...props} mode={mode} min={wrong} />)).toThrow(RangeError);
    if (value !== null) {
      render(<DateTimePicker {...props} mode={mode} value={wrong} />);
      expect(screen.getByRole("alert").textContent).toMatch(/valid/);
      fireEvent.click(open());
      expect(apply().disabled).toBe(true);
    }
  }
);

test.each([{ label: " " }, { mode: "instant" }, { locale: "fr" }, { min: last, max: first },
  { isDisabled: () => 1 }, { onChange: null }, { className: 0 }, { renderDay: true }])(
  "refuses invalid options %j", override => {
    expect(() => render(<DateTimePicker {...{ ...props, ...override } as DateTimePickerProps} />)).toThrow();
  }
);

test.each([{ start: last, end: first }, { start: first }, { start: "2023-02-29", end: last },
  range, first, false])("invalid initial range blocks apply but can be cleared %j", async value => {
  const save = vi.fn();
  const user = userEvent.setup();
  render(<DateTimePicker {...props} mode="range" value={value as typeof range}
    isDisabled={date => date === leap} onChange={save} />);
  expect(screen.getByRole("alert")).toBeTruthy();
  await user.click(open());
  expect(apply().disabled).toBe(true);
  await user.click(button("Clear"));
  expect(save).not.toHaveBeenCalled();
  await user.click(apply());
  expect(save.mock.calls).toEqual([[null]]);
});

test.each([true, false])("date is a controlled field, keyboard and slots %s", async extended => {
  const user = userEvent.setup();
  const save = vi.fn();
  render(<DateTimePicker {...props} {...(extended ? custom : {})} min={first} max={last}
    onChange={save} />);
  await user.click(open());
  expect(button(/February 27,/).getAttribute("aria-disabled")).toBe("true");
  expect(document.activeElement).toBe(button(/February 28,/));
  await user.keyboard("{ArrowRight}{Enter}");
  expect(screen.getByRole("status").textContent).toContain("29");
  expect(save).not.toHaveBeenCalled();
  await user.click(apply());
  expect(save.mock.calls).toEqual([[leap]]);
  expect(open().textContent).toContain("28");
  expect(document.activeElement).toBe(open());
  await user.click(open());
  await user.click(button(/Next month$/));
  expect(button(/March 1,/)).toBeTruthy();
  await user.click(button(/Previous month$/));
  expect(button(/February 29,/)).toBeTruthy();
  await user.click(button(/Cancel$/));
  expect(document.activeElement).toBe(open());
  expect(save).toHaveBeenCalledTimes(1);
});

test.each([true, false])("inclusive range, reject reverse and disabled interior %s", async extended => {
  const save = vi.fn();
  const user = userEvent.setup();
  render(<DateTimePicker {...props} {...(extended ? custom : {})} mode="range" value={null}
    min="2024-02-26" max={leap} isDisabled={d => d === first} onChange={save} />);
  await user.click(open());
  await user.click(button(/February 27,/));
  expect(apply().disabled).toBe(true);
  await user.click(button(/February 26,/));
  expect(screen.getByRole("status").textContent).toContain("End date");
  await user.click(button(/February 29,/));
  expect(screen.getByRole("status").textContent).toContain("unavailable");
  expect(apply().disabled).toBe(true);
  await user.click(button(/February 27,/));
  await user.click(apply());
  expect(save.mock.calls).toEqual([[{ start: "2024-02-27", end: "2024-02-27" }]]);
});

test.each(["min", "max", "mode", "value", "isDisabled"])("invalidates draft on %s change", async key => {
  const save = vi.fn();
  const user = userEvent.setup();
  const { rerender } = render(<DateTimePicker {...props} onChange={save} />);
  await user.click(open());
  await user.click(button("Clear"));
  const next = { min: first, max: last, mode: "time", value: leap, isDisabled: () => false };
  rerender(<DateTimePicker {...props} onChange={save} {...{ [key]: next[key as keyof typeof next] }} />);
  expect(screen.queryByRole("grid")).toBeNull();
  expect(document.activeElement).toBe(open());
  expect(save).not.toHaveBeenCalled();
});

test("equivalent range survives host render and format receives a copy", async () => {
  const user = userEvent.setup();
  const format = vi.fn(({ start, end }: typeof range, locale: string) => start + " / " + end + locale);
  const view = (value: typeof range) => <DateTimePicker {...props} mode="range" value={value} format={format} />;
  const { rerender } = render(view(range));
  expect(format.mock.calls[0][0]).not.toBe(range);
  expect(open().textContent).toContain(last + "en-US");
  await user.click(open());
  await user.click(button(/February 28,/));
  rerender(view({ ...range }));
  expect(apply().disabled).toBe(true);
  await user.keyboard("{Escape}");
  expect(document.activeElement).toBe(open());
});

test.each(["00:00", "23:59", "01:30", "02:30"])("wall time %s round trips without an offset", async time => {
  const user = userEvent.setup();
  const save = vi.fn();
  render(<DateTimePicker {...props} onChange={save} mode="time" value={null} min="00:00" max="23:59" />);
  await user.click(open());
  const input = screen.getByLabelText(label, { selector: "input" });
  expect(document.activeElement).toBe(input);
  fireEvent.input(input, { target: { value: time } });
  await user.click(apply());
  expect(save.mock.calls).toEqual([[time]]);
});

test("time constraints, clear, cancel, IME and unmount", async () => {
  const user = userEvent.setup();
  const save = vi.fn();
  const { unmount } = render(<DateTimePicker {...props} mode="time" value="12:00"
    min="11:59" max="12:01" isDisabled={v => v === "12:01"} onChange={save} />);
  await user.click(open());
  const input = screen.getByLabelText(label, { selector: "input" });
  for (const value of ["11:58", "12:02", "12:01", ""]) {
    fireEvent.input(input, { target: { value } });
    expect(apply().disabled).toBe(true);
  }
  fireEvent.keyDown(input, { key: "Escape", isComposing: true });
  await user.click(button("Clear"));
  await user.click(button(/Cancel$/));
  expect(open().textContent).toContain("12:00");
  await user.click(open());
  unmount();
  await user.keyboard("{Enter}{Escape}");
  expect(save).not.toHaveBeenCalled();
});

test("defaults and escaped label, button and day text", async () => {
  const user = userEvent.setup();
  const html = "<img src=x>";
  render(<DateTimePicker label={html} onChange={vi.fn()} value={first}
    renderDay={() => html} renderButton={() => html} />);
  await user.click(button(/열기/));
  expect(button(/2월 29일/).textContent).toBe(html);
  expect(document.querySelector("img")).toBeNull();
  expect(button(/적용$/)).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(document.activeElement).toBe(button(/열기/));
});

test.each(["0001-01-01", "0099-12-31", "1900-02-28", "2000-02-29", "9999-12-31"])(
  "Gregorian year boundaries %s", async date => {
    const save = vi.fn();
    const user = userEvent.setup();
    render(<DateTimePicker {...props} value={date} onChange={save} />);
    await user.click(open());
    expect(document.activeElement?.getAttribute("role")).toBe("button");
    await user.keyboard("{Enter}");
    await user.click(apply());
    expect(save.mock.calls).toEqual([[date]]);
  }
);

test.each(["start", "end"] as const)("revalidates a reused range when %s changes", async field => {
  const user = userEvent.setup();
  const value = { ...range };
  const save = vi.fn();
  const view = () => <DateTimePicker {...props} mode="range" value={value} onChange={save} />;
  const { rerender } = render(view());
  await user.click(open());
  await user.click(button("Clear"));
  value[field] = "2024-02-30";
  rerender(view());
  expect(document.activeElement).toBe(open());
  expect(screen.getByRole("alert").textContent).toContain("valid");
  await user.click(open());
  expect(apply().disabled).toBe(true);
  value[field] = leap;
  rerender(view());
  expect(screen.queryByRole("alert")).toBeNull();
  await user.click(open());
  await user.click(apply());
  expect(save.mock.calls).toEqual([[value]]);
});

test("an external edit keeps focus through host replacements", async () => {
  const user = userEvent.setup();
  const view = (max: string) => <>
    <DateTimePicker {...props} max={max} />
    <input aria-label="Notes" />
  </>;
  const { rerender } = render(view(last));
  await user.click(open());
  const notes = screen.getByRole("textbox") as HTMLInputElement;
  await user.type(notes, "abc");
  rerender(view(leap));
  expect(screen.queryByRole("grid")).toBeNull();
  await user.keyboard("def");
  expect(notes.value).toBe("abcdef");
});

test("a rejected time draft does not participate in form validation", async () => {
  const user = userEvent.setup();
  render(<form aria-label="Host">
    <DateTimePicker {...props} mode="time" value="12:34" min="12:00" />
  </form>);
  await user.click(open());
  const input = screen.getByLabelText(label, { selector: "input" }) as HTMLInputElement;
  fireEvent.input(input, { target: { value: "11:30" } });
  expect(apply().disabled).toBe(true);
  expect(input.form).toBeNull();
  expect((screen.getByRole("form") as HTMLFormElement).checkValidity()).toBe(true);
});

test("visible labels lead button names and decorative slots keep an action", async () => {
  const user = userEvent.setup();
  render(<DateTimePicker {...props} {...custom} />);
  await user.click(button("Trip · Feb 28, 2024 OPEN Open"));
  expect(button("Confirm trip Apply")).toBeTruthy();
  expect(button("Clear")).toBeTruthy();
  expect(button("PREVIOUS Previous month")).toBeTruthy();
  expect(button("NEXT Next month")).toBeTruthy();
  expect(button("CANCEL Cancel")).toBeTruthy();
});

for (const locale of ["ko-KR", "en-US"] as const) {
  for (const mode of ["date", "range"] as const) {
    test.each(["0001-01-01", "9999-12-31"])(locale + " " + mode + " filters padding at %s", async date => {
      const seen = new Set<string>();
      const shown = new Set<string>();
      const record = (set: Set<string>, field: string) => {
        if (field < "0001-01-01" || field > "9999-12-31") throw Error("Outside calendar");
        set.add(field);
      };
      const user = userEvent.setup();
      const save = vi.fn();
      const selection = mode === "range"
        ? { mode, value: { start: date, end: date } } as const
        : { mode, value: date } as const;
      render(<DateTimePicker {...selection} label={label} locale={locale} onChange={save}
        isDisabled={field => { record(seen, field); return false; }}
        renderDay={day => { record(shown, day.date); return day.date.slice(-2); }} />);
      await user.click(button(/^Trip ·/));
      expect(seen.has(date)).toBe(true);
      expect(shown.has(date)).toBe(true);
      expect(document.activeElement?.textContent).toBe(date.slice(-2));
      expect((document.activeElement?.parentElement as HTMLTableCellElement).cellIndex)
        .toBe(date === "0001-01-01" ? 1 : 5);
      await user.keyboard(mode === "range" ? "{Enter}{Enter}" : "{Enter}");
      await user.click(button(locale === "ko-KR" ? "적용" : "Apply"));
      expect(save.mock.calls).toEqual([[selection.value]]);
    });
  }
}
