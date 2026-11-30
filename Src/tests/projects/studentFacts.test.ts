import { test } from "node:test";
import assert from "node:assert/strict";
import { studentFactsText, withRejected, keepCited } from "../../lib/core/index.ts";

const KEYS = ["role", "result"] as const;

test("학생 개요 저장: AI 글과 다르게 저장하면 그 AI 글을 '버린 표현'으로 쌓는다(최근 3개) (D073)", () => {
  const ai = { role: { text: "웹사이트 MVP 구현을 맡았다." }, result: { text: "발표했다." } };
  const first = withRejected(KEYS, { role: "백엔드를 맡았다.", result: "발표했다." }, ai, null);
  assert.deepEqual(first.role.rejected, ["웹사이트 MVP 구현을 맡았다."]);
  assert.equal(first.result.rejected, undefined);
  const again = withRejected(KEYS, { role: "백엔드 API 를 맡았다.", result: "" }, { role: { text: "프론트엔드를 맡았다." } }, first);
  assert.deepEqual(again.role.rejected, ["프론트엔드를 맡았다.", "웹사이트 MVP 구현을 맡았다."]);
});

test("학생이 확인한 사실: 학생 글은 근거 ID 로 인정되고, 버린 표현·태그가 글에 들어간다 (D073)", () => {
  const { text, known } = studentFactsText(
    { role: { text: "백엔드를 맡았다.", rejected: ["MVP 구현을 맡았다."] }, result: { text: "" } },
    [{ code: "K:백엔드", added: true, label: "백엔드" }, { code: "K:보고서", removed: true }],
    (c) => c.replace("K:", ""),
  );
  assert.deepEqual([...known], ["학생·role"]);
  assert.match(text, /\[학생·role\] \(역할\) 백엔드를 맡았다\./);
  assert.match(text, /"MVP 구현을 맡았다\."/);
  assert.match(text, /넣은 태그: 백엔드/);
  assert.match(text, /뺀 태그.*보고서/);
  // AI 가 학생 글 ID 를 근거로 달면 남고, 없는 ID 는 버린다
  const { fields } = keepCited({ role: { text: "백엔드 API 를 맡았다.", sids: ["학생·role", "학생·없음"] } }, known);
  assert.deepEqual(fields.role.sids, ["학생·role"]);
});

test("학생이 확인한 사실이 없으면 빈 글 (D073)", () => {
  assert.equal(studentFactsText(null, [], (c) => c).text, "");
});
