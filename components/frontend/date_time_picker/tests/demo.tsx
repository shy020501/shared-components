import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { DateTimePicker, type DateTimePickerProps } from "@shared-components/date-time-picker";
import { custom } from "./layout";

const root = createRoot(document.getElementById("root")!);
function show(props: DateTimePickerProps | null, extended = false) {
  const calls: unknown[] = [];
  const save = (value: unknown) => calls.push(value);
  const block = (date: string) => date === "2024-03-10";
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
