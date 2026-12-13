import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { DateTimePicker, type DateTimePickerProps } from "@shared-components/date-time-picker";
import { custom } from "./layout";

const root = createRoot(document.getElementById("root")!);
function show(props: DateTimePickerProps | null, extended = false) {
  const calls: unknown[] = [];
  const save = (value: unknown) => calls.push(value);
  const block = (date: string) => {
    if (props?.mode !== "time" && (date < "0001-01-01" || date > "9999-12-31")) {
      throw Error("Disabled predicate received a date outside the supported calendar");
    }
    return date === "2024-03-10";
  };
  flushSync(() => root.render(props && (
    <DateTimePicker {...props} {...(extended ? custom : {})} onChange={save} isDisabled={block} />
  )));
  Object.assign(window, { calls });
}
Object.assign(window, { show });

function pair(both: boolean) {
  const shared = { value: "2024-02-28", onChange: () => {} };
  flushSync(() => root.render(<>
    {both && <DateTimePicker label="A" {...shared} />}
    <DateTimePicker label="B" {...shared} />
  </>));
}
Object.assign(window, { pair });

const sameRange = { start: "2024-02-28", end: "2024-02-29" };
function host(end: string, locale: "en-US" | "ko-KR", extended: boolean) {
  sameRange.end = end;
  const slots = extended ? custom : {};
  const save = (value: unknown) => { throw Error("Unexpected commit " + typeof value); };
  flushSync(() => root.render(
    <form onSubmit={event => {
      event.preventDefault();
      event.currentTarget.dataset.submitted = "true";
    }}>
      <DateTimePicker {...slots} mode="range" label="Dates" value={sameRange} onChange={save} locale={locale} />
      <DateTimePicker {...slots} mode="time" label="Time" value="12:34" min="12:00" onChange={save} locale={locale} />
      <input aria-label="Notes" />
      <button type="submit">Submit</button>
    </form>
  ));
}
Object.assign(window, { host });
