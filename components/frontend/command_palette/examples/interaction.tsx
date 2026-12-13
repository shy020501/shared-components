import { Activity } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { CommandPalette, type Command, type CommandPaletteProps } from "@shared-components/command-palette";
import { grouped } from "./extended";
import { verify } from "./basic";

const root = createRoot(document.getElementById("fixture")!);
const jobs: { id: string; signal: AbortSignal; resolve: () => void; reject: () => void }[] = [];
const run = (id: string) => (signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => jobs.push({ id, signal, resolve, reject: () => reject(Error("private")) }));

function show(
  custom: boolean, shortcut?: CommandPaletteProps["shortcut"], revision = 0,
  change?: "filter" | "remove" | "disable" | "hide" | "revision" | "replace",
  hidden = false,
) {
  const props: Partial<CommandPaletteProps> = custom ? grouped : {};
  const search: CommandPaletteProps["search"] = change === "filter" ? (command, query) => {
    if (command.id === "end") {
      if (query === "throw") throw Error("private-filter-error");
      if (query === "invalid") return "private-filter-value" as unknown as boolean;
      if (query === "async") return Promise.reject(Error("private-filter-async")) as unknown as boolean;
    }
    return command.id === "start";
  } : props.search;
  const commands: Command[] = [
    {
      id: "start", label: "First", keywords: ["Alpha"], group: "Navigation", revision,
      disabled: change === "disable", run: run(change === "replace" ? "new-first" : "first"),
    },
    { id: "blocked", label: "Locked", disabled: true, group: "Navigation", run: run("locked") },
    { id: "end", label: "Last", group: "Tools", run: run("last") },
  ];
  if (change === "remove") commands.shift();
  flushSync(() => root.render(
    <Activity mode={hidden ? "hidden" : "visible"}>
      <CommandPalette {...props} shortcut={shortcut} commands={commands}
        search={change === "hide" ? () => false : search} />
    </Activity>,
  ));
}

Object.assign(window, {
  show, jobs, removePalette: () => flushSync(() => root.render(null)),
  example: verify,
});
