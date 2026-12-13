import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { CommandPalette, type CommandPaletteProps } from "@shared-components/command-palette";
import { grouped } from "./extended";
import { verify } from "./basic";

const root = createRoot(document.getElementById("fixture")!);
const jobs: { id: string; signal: AbortSignal; resolve: () => void; reject: () => void }[] = [];
const run = (id: string) => (signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => jobs.push({ id, signal, resolve, reject: () => reject(Error("private")) }));

function show(custom: boolean, shortcut?: CommandPaletteProps["shortcut"], revision = 0) {
  const props = custom ? grouped : {};
  flushSync(() => root.render(
    <CommandPalette {...props} shortcut={shortcut} commands={[
      { id: "start", label: "First", keywords: ["Alpha"], group: "Navigation", run: run("first"), revision },
      { id: "blocked", label: "Locked", disabled: true, group: "Navigation", run: run("locked") },
      { id: "end", label: "Last", group: "Tools", run: run("last") },
    ]} />,
  ));
}

Object.assign(window, {
  show, jobs, removePalette: () => flushSync(() => root.render(null)),
  example: verify,
});
