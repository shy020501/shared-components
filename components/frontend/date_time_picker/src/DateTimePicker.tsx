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

// Compare and validate the same fields, including when a host reuses its object.
function useValue(input: Value) {
  const pair = input !== null && typeof input === "object" && !Array.isArray(input);
  const start = pair ? input.start : "";
  const end = pair ? input.end : "";
  const scalar = pair ? null : input;
  return useMemo(() => pair ? { start, end } : scalar, [pair, start, end, scalar]);
}

function sameValue(a: Value, b: Value) {
  return Object.is(a, b) || (isRange(a) && isRange(b) && a.start === b.start && a.end === b.end);
}

type Edit = {
  original: Pick<DateTimePickerProps, "mode" | "min" | "max" | "isDisabled"> & { value: Value };
  draft: Value;
  start?: string;
  rejected?: "reversed" | "unavailable";
};

export function DateTimePicker(props: DateTimePickerProps) {
  checkOptions(props);
  const { label, className, locale = "ko-KR", mode = "date", min, max, isDisabled } = props;
  const value = useValue(props.value);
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
    const trigger = opener.current;
    // Removing a focused panel leaves focus on the document body. An outside
    // control may already have focus when the host replaces a value.
    if (!open && wasOpen.current && trigger) {
      const doc = trigger.ownerDocument;
      if (!replaced || doc.activeElement === doc.body) trigger.focus();
    }
    wasOpen.current = open;
  }, [open, replaced]);

  const committedError = useMemo(
    () => problem({ mode, min, max, isDisabled }, value),
    [mode, min, max, isDisabled, value],
  );
  const committed = committedError ? text.invalid : value === null ? text.empty : display(props, value, locale);
  function button(action: Action) {
    const content = props.renderButton ? props.renderButton({ action }) : text[action];
    const caption = action === "open"
      ? <>{label} · {committed} <span>{content}</span></>
      : content;
    if (!props.renderButton) return { children: caption };
    // Read the visible label first. Also name the action for icon-only slots.
    const id = panel + "-" + action;
    return {
      "aria-labelledby": id + " " + id + "-action",
      children: <>
        <span id={id}>{caption}</span>
        <span id={id + "-action"} hidden>{text[action]}</span>
      </>,
    };
  }

  function begin() {
    setEdit({ original: { mode, min, max, isDisabled, value }, draft: value });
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
    function checkPartial(input: HTMLInputElement) {
      // A native time field can be partially edited without an input event.
      if (input.validity.badInput && draft !== "") change("");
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
        if (draft === null || isRange(draft)) props.onChange(draft && { ...draft });
      } else if (draft === null || typeof draft === "string") {
        props.onChange(draft);
      }
    }

    const picker = (
      <div className="sc-dtp-picker">
        {time ? (
          <label>{label}
            {/* The panel id belongs to a div, keeping this draft out of any enclosing form. */}
            <input ref={clock} form={panel} autoFocus type="time" step={60} min={props.min} max={props.max}
              value={typeof draft === "string" && error !== "invalid" ? draft : ""}
              aria-invalid={!!error} aria-describedby={status}
              onInput={event => change(event.currentTarget.value)}
              onKeyUp={event => checkPartial(event.currentTarget)}
              onBlur={event => checkPartial(event.currentTarget)}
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
        }} {...button("clear")} />
        <button type="button" aria-label={text.cancel} onClick={() => setEdit(null)} {...button("cancel")} />
        <button type="button" aria-label={text.apply} disabled={!!error || !!start} onClick={apply}
          {...button("apply")} />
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
        onClick={() => open ? setEdit(null) : begin()} {...button("open")} />
      {!open && committedError && <div role="alert" className="sc-dtp-error">{text[committedError]}</div>}
      {open && <div id={panel} role="group" aria-label={label} aria-describedby={status}>
        {content(edit)}
      </div>}
    </div>
  );
}
