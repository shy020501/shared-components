import { parseDate, type CalendarDate } from "@internationalized/date";
import type { ReactNode } from "react";

type Range = { start: string; end: string };
export type Value = Range | string | null;
export type Locale = "ko-KR" | "en-US";
export type Action = "open" | "apply" | "clear" | "cancel" | "previous" | "next";

type Controlled<T> = {
  value: T | null;
  onChange: (value: T | null) => void;
  format?: (value: T, locale: Locale) => string;
};

export type DateTimePickerProps = {
  label: string;
  className?: string;
  min?: string;
  max?: string;
  locale?: Locale;
  isDisabled?: (value: string) => boolean;
  renderDay?: (day: { date: string; selected: boolean; disabled: boolean; today: boolean }) => ReactNode;
  renderButton?: (button: { action: Action }) => ReactNode;
  renderLayout?: (layout: { picker: ReactNode; actions: ReactNode }) => ReactNode;
} & (
  | ({ mode?: "date" | "time" } & Controlled<string>)
  | ({ mode: "range" } & Controlled<Range>)
);

export function readDate(value: unknown): CalendarDate | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  try {
    const date = parseDate(value);
    return date.toString() === value ? date : null;
  } catch {
    return null;
  }
}

function validField(value: unknown, time: boolean): value is string {
  return time
    ? typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
    : !!readDate(value);
}

export function checkOptions(props: DateTimePickerProps) {
  const { label, mode = "date", locale = "ko-KR", min, max, className } = props;
  if (typeof label !== "string" || !label.trim() ||
      (mode !== "date" && mode !== "range" && mode !== "time") ||
      (locale !== "ko-KR" && locale !== "en-US") ||
      (className !== undefined && typeof className !== "string") ||
      typeof props.onChange !== "function" ||
      [props.isDisabled, props.format, props.renderButton, props.renderDay, props.renderLayout]
        .some(fn => fn !== undefined && typeof fn !== "function")) {
    throw new TypeError("Invalid DateTimePicker options");
  }
  if ((min !== undefined && !validField(min, mode === "time")) ||
      (max !== undefined && !validField(max, mode === "time")) ||
      (min !== undefined && max !== undefined && min > max)) {
    throw new RangeError("Invalid DateTimePicker bounds");
  }
}

type Constraints = Pick<DateTimePickerProps, "mode" | "min" | "max" | "isDisabled">;

export function disabled(props: Constraints, value: string) {
  if ((props.min && value < props.min) || (props.max && value > props.max)) return true;
  if (!props.isDisabled) return false;
  const result = props.isDisabled(value);
  if (typeof result !== "boolean") throw new TypeError("isDisabled must return a boolean");
  return result;
}

export function isRange(value: Value): value is Range {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && typeof value.start === "string" && typeof value.end === "string";
}

export function problem(props: Constraints, value: Value) {
  if (value === null) return null;
  if (props.mode !== "range") {
    if (!validField(value, props.mode === "time")) return "invalid";
    return disabled(props, value) ? "unavailable" : null;
  }
  if (!isRange(value)) return "invalid";
  const first = readDate(value.start);
  const last = readDate(value.end);
  if (!first || !last) return "invalid";
  if (first.compare(last) > 0) return "reversed";
  if (disabled(props, value.start) || disabled(props, value.end)) return "unavailable";
  if (props.isDisabled) {
    for (let day = first.add({ days: 1 }); day.compare(last) < 0; day = day.add({ days: 1 })) {
      if (disabled(props, day.toString())) return "unavailable";
    }
  }
  return null;
}

export function display(props: DateTimePickerProps, value: Exclude<Value, null>, locale: Locale) {
  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  const date = (s: string) => fmt.format(parseDate(s).toDate("UTC"));
  if (props.mode === "range" && isRange(value)) {
    return props.format ? props.format({ ...value }, locale) : date(value.start) + " – " + date(value.end);
  }
  if (props.mode !== "range" && typeof value === "string") {
    return props.format ? props.format(value, locale) : props.mode === "time" ? value : date(value);
  }
  throw new TypeError("Invalid DateTimePicker display value");
}
