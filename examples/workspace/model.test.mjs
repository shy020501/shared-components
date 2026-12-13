import test from "node:test";
import assert from "node:assert/strict";
import { applyMove, groupsOf, initial, validOrder } from "./model.ts";

const move = {
  itemId: "cover",
  from: { groupId: "제작 중", index: 0 },
  to: { groupId: "검토 중", index: 0 },
};

test("공유 목록은 허용되는 ID 전체를 한 번씩 포함한다", () => {
  for (const order of [initial, "memo~sound,cover", "sound,memo~cover"]) {
    assert.ok(validOrder(order));
    assert.equal(groupsOf(order).length, 2);
  }
  for (const order of ["", "memo~cover", "cover,cover,memo~", "cover,sound~memo",
    "photo,sound,memo~", "cover~sound~memo", "cover,sound,memo,", null]) {
    assert.equal(validOrder(order), false);
  }
});

test("원본을 제거한 뒤 같은 그룹 마지막과 빈 그룹 0에 삽입한다", () => {
  assert.equal(applyMove(initial, move), "sound,memo~cover");
  assert.equal(applyMove(initial, { ...move, to: { ...move.from, index: 2 } }), "sound,memo,cover~");
  assert.equal(applyMove("sound,memo~cover", {
    itemId: "cover", from: move.to, to: move.from,
  }), initial);
});

test("확정 시 원본 위치·정책·목적지를 다시 검사한다", () => {
  for (const to of [move.from, { ...move.to, groupId: "기타" },
    ...[-1, 1, 0.5, NaN].map(index => ({ ...move.to, index }))]) {
    assert.equal(applyMove(initial, { ...move, to }), undefined);
  }
  assert.equal(applyMove("sound,cover,memo~", move), undefined);
  assert.equal(applyMove(initial, { ...move, itemId: "memo", from: { ...move.from, index: 2 } }), undefined);
});
