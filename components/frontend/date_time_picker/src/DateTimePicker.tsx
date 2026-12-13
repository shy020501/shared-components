import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CalendarView } from "./calendar";
import {
  checkOptions, display, isRange, problem,
  type Action, type DateTimePickerProps, type Value,
} from "./values";
import "./picker.css";

const messages = {
  "ko-KR": {
    open: "열기", apply: "적용", clear: "초기화", cancel: "취소", previous: "이전 달", next: "다음 달",
    invalid: "유효한 값을 선택하세요.", unavailable: "선택할 수 없는 값이 포함되어 있습니다.",
    reversed: "종료일은 시작일과 같거나 이후여야 합니다.", empty: "선택 없음",
    start: "시작일을 선택하세요.", end: "종료일을 선택하세요.", selection: "선택",
  },
  "en-US": {
    open: "Open", apply: "Apply", clear: "Clear", cancel: "Cancel", previous: "Previous month", next: "Next month",
    invalid: "Choose a valid value.", unavailable: "Selection includes an unavailable value.",
    reversed: "End date must be on or after the start date.", empty: "No selection",
    start: "Choose a start date.", end: "Choose an end date.", selection: "Selected",
  },
};

function snapshot({ mode = "date", min, max, value, isDisabled }: DateTimePickerProps) {
  return { mode, min, max, isDisabled,
    value: isRange(value) ? { start: value.start, end: value.end } : value };
}

function sameValue(a: Value, b: Value) {
  return Object.is(a, b) || (isRange(a) && isRange(b) && a.start === b.start && a.end === b.end);
}

type Edit = {
  original: ReturnType<typeof snapshot>;
  draft: Value;
  start?: string;
  rejected?: "reversed" | "unavailable";
};

export function DateTimePicker(props: DateTimePickerProps) {
  checkOptions(props);
  const { label, className, locale = "ko-KR", value, mode = "date" } = props;
  const text = messages[locale];
  const panel = useId();
  const status = useId();
  const opener = useRef<HTMLButtonElement>(null);
  const clock = useRef<HTMLInputElement>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const original = edit?.original;
  const replaced = original && (mode !== original.mode || props.min !== original.min ||
    props.max !== original.max || props.isDisabled !== original.isDisabled ||
    !sameValue(value, original.value));
  const open = edit !== null && !replaced;
  const wasOpen = useRef(false);

  useLayoutEffect(() => {
    if (replaced) setEdit(null);
    if (!open && wasOpen.current) opener.current?.focus();
    wasOpen.current = open;
  }, [open, replaced]);

  const { min, max, isDisabled } = props;
  const committedError = useMemo(
    () => problem({ mode, min, max, isDisabled }, value),
    [mode, min, max, isDisabled, value],
  );
  const committed = committedError ? text.invalid : value === null ? text.empty : display(props, value, locale);
  const button = (action: Action) => props.renderButton ? props.renderButton({ action }) : text[action];

  function begin() {
    const original = snapshot(props);
    setEdit({ original, draft: original.value });
  }

  function content(session: Edit) {
    const { draft, start, rejected } = session;
    const error = rejected ?? (sameValue(draft, value) ? committedError : problem(props, draft));
    const initial = session.original.value;
    const time = mode === "time";
    const selection = start ?? (error ? null : draft);
    const description = start ? start + " · " + text.end
      : error ? "" : draft === null ? (mode === "range" ? text.start : text.empty)
      : text.selection + " " + display(props, draft, locale);
    function change(next: Value) {
      setEdit({ original: session.original, draft: next });
    }
    function choose(day: string) {
      if (mode !== "range") return change(day);
      if (!start) {
        setEdit({ original: session.original, draft: null, start: day });
        return;
      }
      const range = { start, end: day };
      const issue = problem(props, range);
      if (issue === "reversed" || issue === "unavailable") {
        setEdit({ ...session, rejected: issue });
      } else {
        change(range);
      }
    }
    function apply() {
      if (start || error || problem(props, draft)) return;
      if (time && clock.current && (clock.current.validity.badInput ||
          clock.current.value !== (draft ?? ""))) {
        change(clock.current.value);
        return;
      }
      setEdit(null);
      if (props.mode === "range") {
        if (draft === null || isRange(draft)) props.onChange(draft);
      } else if (draft === null || typeof draft === "string") {
        props.onChange(draft);
      }
    }

    const picker = (
      <div className="sc-dtp-picker">
        {time ? (
          <label>{label}
            <input ref={clock} autoFocus type="time" step={60} min={props.min} max={props.max}
              value={typeof draft === "string" && error !== "invalid" ? draft : ""}
              aria-invalid={!!error} aria-describedby={status}
              onInput={event => change(event.currentTarget.value)}
              onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} />
          </label>
        ) : (
          <CalendarView options={props} locale={locale} selection={selection}
            initial={isRange(initial) ? initial.start : typeof initial === "string" ? initial : undefined}
            choose={choose} button={button} />
        )}
        <div id={status} role="status" aria-atomic="true">
          {description}
          {error && <div className="sc-dtp-error">{text[error]}</div>}
        </div>
      </div>
    );
    const actions = (
      <div className="sc-dtp-actions">
        <button type="button" aria-label={text.clear} onClick={() => {
          if (clock.current) clock.current.value = "";
          change(null);
        }}>{button("clear")}</button>
        <button type="button" aria-label={text.cancel} onClick={() => setEdit(null)}>{button("cancel")}</button>
        <button type="button" aria-label={text.apply} disabled={!!error || !!start} onClick={apply}>
          {button("apply")}
        </button>
      </div>
    );
    return props.renderLayout ? props.renderLayout({ picker, actions }) : <>{picker}{actions}</>;
  }

  return (
    <div lang={locale} className={["sc-dtp", className].filter(Boolean).join(" ")}
      onKeyDownCapture={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) {
          if (event.key === "Enter" || event.key === " ") event.preventDefault();
          event.stopPropagation();
        } else if (open && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          setEdit(null);
        }
      }}>
      <button type="button" ref={opener} aria-expanded={open} aria-controls={open ? panel : undefined}
        aria-label={label + " " + text.open + ", " + committed}
        onClick={() => open ? setEdit(null) : begin()}>
        {label} · {committed} <span>{button("open")}</span>
      </button>
      {!open && committedError && <div role="alert" className="sc-dtp-error">{text[committedError]}</div>}
      {open && <div id={panel} role="group" aria-label={label} aria-describedby={status}>
        {content(edit)}
      </div>}
    </div>
  );
}
