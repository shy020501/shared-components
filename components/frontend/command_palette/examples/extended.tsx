import type { CommandPaletteProps } from "@shared-components/command-palette";

export const grouped: CommandPaletteProps = {
  className: "workspace-commands",
  shortcut: { alt: true, key: "j" },
  commands: [
    { id: "start", label: "맨 위", group: "이동", run: () => window.scrollTo(0, 0) },
    { id: "end", label: "맨 아래", group: "이동", run: () => window.scrollTo(0, document.body.scrollHeight) },
  ],
  search: (command, query) => command.id.startsWith(query.toLowerCase()),
  renderGroup: ({ group, count }) => <strong>{group} ({count})</strong>,
  renderCommand: ({ command, active, disabled, pending }) => (
    <span style={{ display: "flex", justifyContent: "space-between", gap: "1em" }}>
      <strong>{command.label}</strong>
      <small>{pending ? "실행 중" : disabled ? "잠김" : active ? "↵" : command.id}</small>
    </span>
  ),
};
