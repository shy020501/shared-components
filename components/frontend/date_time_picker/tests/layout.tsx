import type { DateTimePickerProps } from "@shared-components/date-time-picker";

export const custom = {
  className: "trip",
  renderDay: ({ date, selected, disabled, today }) =>
    <strong data-blocked={disabled} data-current={today}>{date.slice(-2)}{selected && "·"}</strong>,
  renderButton: ({ action }) => <b>{action.toUpperCase()}</b>,
  renderLayout: ({ picker, actions }) => <section>{actions}<hr />{picker}</section>,
} satisfies Partial<DateTimePickerProps>;
