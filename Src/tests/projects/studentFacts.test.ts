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

test("AI 개요 바로잡기: 학생 글 근거는 자기 항목 것만, 학생 글만 근거면 학생 글 그대로 (D081)", async () => {
  const { enforceStudentCitations } = await import("../../lib/core/index.ts");
  const student = { role: { text: "백엔드를 맡았다." }, result: { text: "배포했다." } };
  const { fields } = enforceStudentCitations({
    role: { text: "백엔드를 맡아 결제 시스템까지 만들었다.", sids: ["학생·role"] },
    result: { text: "배포하고 상을 받았다.", sids: ["학생·role", "N1·V1·S2"] },
    reflection: { text: "많이 배웠다.", sids: ["학생·result"] },
  }, student);
  assert.deepEqual(fields.role, { text: "백엔드를 맡았다.", sids: ["학생·role"] });
  assert.deepEqual(fields.result, { text: "배포하고 상을 받았다.", sids: ["N1·V1·S2"] });
  assert.deepEqual(fields.reflection, { text: "", sids: [] });
});

test("학생 개요 저장: 6칸을 비우고 두 번 저장해도 버린 AI 표현이 남는다 (D081)", () => {
  const ai = { role: { text: "MVP 구현을 맡았다." } };
  const first = withRejected(["role"], { role: "백엔드" }, ai, null);
  const cleared = withRejected(["role"], { role: "" }, ai, first);
  const again = withRejected(["role"], { role: "" }, ai, cleared);
  assert.deepEqual(again.role.rejected, ["MVP 구현을 맡았다."]);
});

test("AI 초안을 그대로 확인·저장한 칸은 학생이 쓴 사실로 주지 않는다 (D084)", async () => {
  const { ownWrittenFields, studentFactsText } = await import("../../lib/core/index.ts");
  const saved = { role: { text: "프론트엔드를 맡았다." }, problem: { text: "기록이 흩어져 있었다." } };
  const ai = { role: { text: "프론트엔드를 맡았다." }, problem: { text: "다른 AI 문장." } };
  const own = ownWrittenFields(saved, ai);
  assert.equal(own!.role.text, "");
  assert.equal(own!.problem.text, "기록이 흩어져 있었다.");
  assert.deepEqual([...studentFactsText(own, [], (c) => c).known], ["학생·problem"]);
});

test("AI 초안 앞에 '나는'만 붙이거나 문장부호만 다르면 받아들인 초안으로 본다 (D084)", async () => {
  const { ownWrittenFields } = await import("../../lib/core/index.ts");
  const own = ownWrittenFields({ role: { text: "나는 프론트엔드 개발과 UX/UI 구현을 맡았고, 전체 개발 진행을 조율했다." }, problem: { text: "나는 백엔드를 맡았다." } },
    { role: { text: "프론트엔드 개발과 UX/UI 구현을 맡았고 전체 개발 진행을 조율했다." }, problem: { text: "프론트엔드를 맡았다." } });
  assert.equal(own!.role.text, "");
  assert.equal(own!.problem.text, "나는 백엔드를 맡았다.");
});
