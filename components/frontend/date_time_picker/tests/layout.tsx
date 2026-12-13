import type { DateTimePickerProps } from "@shared-components/date-time-picker";

export const custom = {
  className: "trip",
  renderDay: ({ date, selected, disabled, today }) => {
    if (date < "0001-01-01" || date > "9999-12-31") throw Error("Unsupported calendar cell");
    return <strong data-blocked={disabled} data-current={today}>{date.slice(-2)}{selected && "·"}</strong>;
  },
  renderButton: ({ action }) => {
    if (action === "apply") return <b>Confirm trip</b>;
    if (action === "clear") return (
      <svg aria-hidden="true" width="12" height="12">
        <path d="M1 1L11 11M11 1L1 11" stroke="currentColor" />
      </svg>
    );
    return <b>{action.toUpperCase()}</b>;
  },
  renderLayout: ({ picker, actions }) => <section>{actions}<hr />{picker}</section>,
} satisfies Partial<DateTimePickerProps>;
