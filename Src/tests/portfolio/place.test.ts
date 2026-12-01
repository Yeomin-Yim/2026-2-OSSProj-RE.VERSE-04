import { test } from "node:test";
import assert from "node:assert/strict";
import { basisOf, readPlace, writePlace } from "../../components/portfolio/place.ts";
import { whenLabel } from "../../components/portfolio/whenLabel.ts";

test("마지막으로 보던 곳: 1시간 안이면 그대로, 지나면 없음", () => {
  const now = 1_000_000_000_000;
  const raw = encodeURIComponent(writePlace(3, "p-1", now - 30 * 60_000));
  assert.deepEqual(readPlace(raw, now, 60 * 60_000), { step: 3, cur: "p-1", at: now - 30 * 60_000 });
  assert.equal(readPlace(encodeURIComponent(writePlace(3, "p-1", now - 61 * 60_000)), now, 60 * 60_000), null);
  assert.equal(readPlace("garbage", now, 60 * 60_000), null);
  assert.equal(readPlace(undefined, now, 60 * 60_000), null);
  assert.equal(readPlace(encodeURIComponent(writePlace(2, null, now)), now, 60 * 60_000)?.cur, null);
});

test("기록 지문: 글이 바뀌면 달라지고, 같으면 같다", () => {
  const a = { title: "팀 프로젝트", records: [{ id: "r1", title: "회의", text: "설문을 만들었다" }] };
  assert.equal(basisOf(a), basisOf(structuredClone(a)));
  assert.notEqual(basisOf(a), basisOf({ ...a, records: [{ ...a.records[0], text: "설문을 고쳤다" }] }));
  assert.notEqual(basisOf(a), basisOf({ ...a, records: [] }));
});

test("마지막으로 고친 때 문구", () => {
  const now = new Date(2026, 11, 1, 15, 0);
  assert.equal(whenLabel(new Date(2026, 11, 1, 14, 59, 40).toISOString(), now), "방금");
  assert.equal(whenLabel(new Date(2026, 11, 1, 14, 48).toISOString(), now), "12분 전");
  assert.equal(whenLabel(new Date(2026, 11, 1, 9, 5).toISOString(), now), "오늘 오전 9:05");
  assert.equal(whenLabel(new Date(2026, 10, 30, 14, 20).toISOString(), now), "어제 오후 2:20");
  assert.equal(whenLabel(new Date(2026, 10, 20, 14, 20).toISOString(), now), "11월 20일");
});
