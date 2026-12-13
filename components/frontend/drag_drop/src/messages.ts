import type { Move, Position, Reason, Start } from "./model";

export type Notice =
  | { kind: "start"; start: Start }
  | { kind: "move"; move: Move; allowed: boolean }
  | { kind: "outside" }
  | { kind: "cancel"; start: Start; reason: Reason }
  | { kind: "drop"; move: Move };

const reasons: Record<Reason, string> = {
  denied: "이동 금지", outside: "영역 밖", unchanged: "제자리",
  changed: "목록 변경", cancelled: "사용자 취소",
};
const location = (p: Position) => p.groupId + " " + (p.index + 1) + "번째";

export const korean = {
  instructions: "Space 시작·요청, ↑↓ 위치, ←→ 그룹, Esc 취소",
  button: "이동",
  empty: "빈 그룹",
  end: "맨 끝",
  outside: "영역 밖",
  handle: (id: string) => id + " 이동",
  start: ({ itemId, from }: Start) => itemId + " 이동 시작 · " + location(from),
  move: ({ itemId, to }: Move, allowed: boolean) =>
    itemId + " → " + location(to) + (allowed ? " 이동 가능" : " 이동 금지"),
  cancel: ({ itemId }: Start, reason: Reason) => itemId + " 이동 취소 · " + reasons[reason],
  drop: ({ itemId, to }: Move) => itemId + " → " + location(to) + " 이동 요청",
};

export type Messages = Partial<typeof korean>;

export function checkMessages(messages?: Messages) {
  if (messages === undefined) return;
  if (!messages || typeof messages !== "object" || Array.isArray(messages)) {
    throw new TypeError("DragDrop expects a messages object");
  }
  for (const key of Object.keys(korean) as (keyof Messages)[]) {
    const value = messages[key];
    if (value !== undefined && (typeof value !== typeof korean[key] ||
        (typeof value === "string" && !value.trim()))) {
      throw new TypeError("Invalid DragDrop message: " + key);
    }
  }
}

export function label(value: string | undefined, fallback: string) {
  return typeof value === "string" && value.trim() ? value : fallback;
}

export function describe(notice: Notice | undefined, messages?: Messages): string {
  if (!notice) return "";
  switch (notice.kind) {
    case "start": return label(messages?.start?.(notice.start), korean.start(notice.start));
    case "move": return label(messages?.move?.(notice.move, notice.allowed),
      korean.move(notice.move, notice.allowed));
    case "outside": return messages?.outside ?? korean.outside;
    case "cancel": return label(messages?.cancel?.(notice.start, notice.reason),
      korean.cancel(notice.start, notice.reason));
    case "drop": return label(messages?.drop?.(notice.move), korean.drop(notice.move));
  }
}
