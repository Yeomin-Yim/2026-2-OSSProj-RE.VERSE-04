import { test } from "node:test";
import assert from "node:assert/strict";
import { looksEmptyDay } from "../../lib/core/gcam-import/emptyDay.ts";

test("한 일이 드러나지 않는 짧은 기록", () => {
  assert.equal(looksEmptyDay("배운 점\n특별히 없었다."), true);
  assert.equal(looksEmptyDay("특별히 배운 것은 없었고"), true);
  assert.equal(looksEmptyDay("몸이 아파서 못 나왔다."), true);
});
test("활동이 적힌 기록은 그대로", () => {
  assert.equal(looksEmptyDay("배운 점\n인터뷰 질문지를 만들었다."), false);
  // 길면 다른 활동이 섞였을 수 있어 건드리지 않는다
  assert.equal(looksEmptyDay("특별히 배운 것은 없었고, 그냥 인터뷰를 해야하는 날짜가 정해져서 그때 해야겠다고 생각했다."), false);
});
