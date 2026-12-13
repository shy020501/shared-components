import { getLocalTimeZone, parseDate, toCalendarDate, today, toZoned } from "@internationalized/date";
import { Button, Calendar, CalendarCell, CalendarGrid, Heading, I18nProvider } from "react-aria-components";
import type { ReactNode } from "react";
import { disabled, readDate, type DateTimePickerProps, type Locale, type Value } from "./values";

type Props = {
  options: DateTimePickerProps;
  locale: Locale;
  selection: Value;
  initial: string | undefined;
  choose: (day: string) => void;
  button: (action: "previous" | "next") => { children: ReactNode; "aria-labelledby"?: string };
};

export function CalendarView({ options, locale, selection, initial, choose, button }: Props) {
  const names = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" });
  const localToday = today(getLocalTimeZone()).toString();
  const range = options.mode === "range";
  // The grid handles a single activation at a time. Keep ordered range state
  // outside the engine so it cannot sort endpoints or truncate a blocked span.
  const single = !range && typeof selection === "string" ? parseDate(selection) : null;
  return (
    <I18nProvider locale={locale}>
      <Calendar
        aria-label={options.label}
        autoFocus
        defaultFocusedValue={readDate(initial) ?? undefined}
        minValue={parseDate(options.min ?? "0001-01-01")}
        maxValue={parseDate(options.max ?? "9999-12-31")}
        isDateUnavailable={day => disabled(options, day.toString())}
        value={single && toZoned(single, "UTC")}
        onChange={day => choose(toCalendarDate(day).toString())}
      >
        <div className="sc-dtp-month">
          <Button slot="previous" aria-label={locale === "ko-KR" ? "이전 달" : "Previous month"}
            {...button("previous")} />
          <Heading />
          <Button slot="next" aria-label={locale === "ko-KR" ? "다음 달" : "Next month"}
            {...button("next")} />
        </div>
        <CalendarGrid>
          {day => {
            const date = day.toString();
            const selected = typeof selection === "string" ? date === selection
              : !!selection && date >= selection.start && date <= selection.end;
            const current = date === localToday;
            return (
              <CalendarCell key={date} date={day}
                render={props => (
                  <div {...props} aria-label={names.format(day.toDate("UTC"))}
                    aria-pressed={range ? selected : undefined}
                    aria-current={current ? "date" : undefined}
                    data-today={current || undefined} data-selected={selected || undefined} />
                )}>
                {state => options.renderDay
                  ? options.renderDay({ date, selected, today: current, disabled: state.isDisabled || state.isUnavailable })
                  : day.day}
              </CalendarCell>
            );
          }}
        </CalendarGrid>
      </Calendar>
    </I18nProvider>
  );
}
