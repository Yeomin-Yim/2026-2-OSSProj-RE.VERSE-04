import { test } from "node:test";
import assert from "node:assert/strict";
import { IMPORT_STALE_MS, isImportStale } from "../../lib/core/index.ts";

const at = (msAgo: number, now: number) => new Date(now - msAgo).toISOString();

test("백그라운드 일꾼 멈춤 판단: reading 이고 2분 넘게 진행이 없을 때만", () => {
  const now = Date.parse("2026-11-30T03:00:00Z");
  assert.equal(isImportStale({ status: "reading", updated_at: at(IMPORT_STALE_MS + 1000, now) }, now), true);
  assert.equal(isImportStale({ status: "reading", updated_at: at(50_000, now) }, now), false, "묶기(40~50초) 중에는 멈춘 게 아니다");
  assert.equal(isImportStale({ status: "ready", updated_at: at(3_600_000, now) }, now), false, "다 읽은 건 다시 돌리지 않는다");
  assert.equal(isImportStale({ status: "reading", updated_at: "이상한 값" }, now), false);
});

test("실패로 표시한 가져오기는 다시 돌리지 않는다 (D133)", () => {
  const now = Date.parse("2026-11-30T03:00:00Z");
  const old = new Date(now - IMPORT_STALE_MS - 1000).toISOString();
  assert.equal(isImportStale({ status: "reading", updated_at: old, failure: { message: "x", missing: true, at: old } }, now), false);
  assert.equal(isImportStale({ status: "reading", updated_at: old, failure: null }, now), true);
});
