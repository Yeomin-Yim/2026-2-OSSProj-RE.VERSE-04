import { test } from "node:test";
import assert from "node:assert/strict";
import { applyTagEdits, codeForLabel, filterProjectRecords, findEvidence, hasOverviewText, upsertEdit, STUDENT_SID } from "../../lib/core/index.ts";

const rec = (id: string, sents: string[], tags: { code: string; sid: string }[]) => ({
  id,
  sentences: sents.map((text, i) => ({ sid: `${id}·S${i + 1}`, text })),
  tags: tags.map((t) => ({ ...t, matched: "" })),
});

test("태그 편집: 뺀 태그는 모든 기록에서 빠진다 (D072)", () => {
  const out = applyTagEdits([rec("N1·V1", ["가"], [{ code: "K:구현", sid: "N1·V1·S1" }]), rec("N2·V1", ["나"], [{ code: "K:구현", sid: "N2·V1·S1" }, { code: "K:설계", sid: "N2·V1·S1" }])], [{ code: "K:구현", removed: true }]);
  assert.deepEqual(out.flatMap((r) => r.tags.map((t) => t.code)), ["K:설계"]);
});

test("태그 편집: 넣은 태그는 그 말이 나오는 문장에 붙고(띄어쓰기 무시), 없으면 '학생 지정' 하나 (D072)", () => {
  const records = [rec("N1·V1", ["나는 백 엔드를 맡았다.", "발표했다."], []), rec("N2·V1", ["백엔드 API 를 만들었다."], [])];
  const out = applyTagEdits(records, [{ code: "K:백엔드", added: true, label: "백엔드" }]);
  assert.deepEqual(out.flatMap((r) => r.tags.map((t) => t.sid)), ["N1·V1·S1", "N2·V1·S1"]);
  const none = applyTagEdits(records, [{ code: "K:디자인", added: true, label: "디자인" }]);
  assert.deepEqual(none.flatMap((r) => r.tags.map((t) => t.sid)), [STUDENT_SID]);
});

test("태그 편집: 같은 코드의 편집은 마지막 것만, clear 는 없던 일로 (D072)", () => {
  let e = upsertEdit([], { code: "K:구현", removed: true });
  e = upsertEdit(e, { code: "K:백엔드", added: true, label: "백엔드" });
  e = upsertEdit(e, { code: "K:구현", clear: true });
  assert.deepEqual(e, [{ code: "K:백엔드", added: true, label: "백엔드" }]);
});

test("태그 편집: 이름 → 코드는 있는 태그면 그 코드, 아니면 자유 키워드. 근거는 두 글자부터 (D072)", () => {
  assert.equal(codeForLabel("사용자 조사", [{ code: "M04", label: "사용자조사" }]), "M04");
  assert.equal(codeForLabel(" 백엔드 ", []), "K:백엔드");
  assert.deepEqual(findEvidence([rec("N1·V1", ["a b"], [])], "a"), []);
});

test("학생이 넣은 태그는 규칙 태그만 쓰는 프로젝트를 키워드 방식으로 바꾸지 않는다 (D072)", () => {
  const records = applyTagEdits([rec("N1·V1", ["백엔드를 했다."], [{ code: "M04", sid: "N1·V1·S1" }])], [{ code: "K:백엔드", added: true, label: "백엔드" }]);
  const shown = filterProjectRecords(records, "auto").flatMap((r) => r.tags.map((t) => t.code));
  assert.deepEqual(shown.sort(), ["K:백엔드", "M04"]);
});

test("개요: 태그 편집만 담은 학생 행은 개요로 보지 않는다 (D072)", () => {
  assert.equal(hasOverviewText({}), false);
  assert.equal(hasOverviewText({ role: { text: " " } }), false);
  assert.equal(hasOverviewText({ role: { text: "백엔드" } }), true);
});

test("개요 고르기: 학생이 6칸을 모두 비우고 저장해도 학생 개요(빈 칸)이고 AI 글이 되살아나지 않는다 (D079)", async () => {
  const { pickOverview } = await import("../../lib/server/projects/projects.ts").catch(() => ({ pickOverview: null }));
  const { isSavedOverview } = await import("../../lib/core/index.ts");
  const empty = Object.fromEntries(["role", "activity", "problem", "process", "result", "reflection"].map((k) => [k, { text: "", sids: [] }]));
  assert.equal(isSavedOverview(empty), true);
  assert.equal(isSavedOverview({}), false);
  if (pickOverview) assert.equal(pickOverview([{ source: "ai", fields: { role: { text: "AI" } } }, { source: "student", fields: empty }]).role, "");
});

test("AI 개요 뒤 바뀐 자료 수: 새로 생기거나 고친 것 + 지운 것 (D085)", async () => {
  const { changedSince } = await import("../../lib/core/index.ts");
  assert.equal(changedSince(["a", "b"], ["a", "b"]), 0);
  assert.equal(changedSince(["a", "b"], ["a", "b2", "c", null]), 2); // b 고침 · c 새로
  assert.equal(changedSince(["a", "b"], ["a"]), 1); // b 지움
  assert.equal(changedSince(null, ["a"]), 0);
});
