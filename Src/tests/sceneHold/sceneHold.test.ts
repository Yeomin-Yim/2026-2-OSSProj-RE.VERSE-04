// 실행: cd Src && npm test   (판단기록 D033)
import { test } from "node:test";
import assert from "node:assert/strict";
import { sceneHoldMs, SCENE_DELAY_MS as D, SCENE_MIN_VISIBLE_MS as M } from "../../lib/core/sceneHold/index.ts";

test("장면이 나타나기 전에 끝나면 더 보여 주지 않는다(깜빡임 방지)", () => {
  assert.equal(sceneHoldMs(0), 0);
  assert.equal(sceneHoldMs(D - 1), 0);
});

test("나타난 뒤 일찍 끝나면 최소 시간까지 남은 만큼 더 보여 준다", () => {
  assert.equal(sceneHoldMs(D), M);
  assert.equal(sceneHoldMs(D + 300), M - 300);
});

test("최소 시간보다 오래 걸렸으면 끝나는 즉시 전환", () => {
  assert.equal(sceneHoldMs(D + M), 0);
  assert.equal(sceneHoldMs(D + M + 2000), 0);
});
