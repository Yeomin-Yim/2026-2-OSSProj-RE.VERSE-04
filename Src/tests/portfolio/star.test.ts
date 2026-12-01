import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanStarFacts, starFactsText, validateStructuredDraft } from "../../lib/core/index.ts";

const ev = new Map([
  ["s1", "설문조사 폼을 만들고 볼더에게 피드백을 받았다."],
  ["s2", "팀원들이 팀명 후보를 정했다."],
  ["s3", "다음에는 저니맵적 생각을 하면 좋겠다."],
  ["s4", "시간이 부족해 팀명을 결정까지는 하지 못했다."],
]);
const empty = { text: "", sids: [] };
const draft = (simple: Record<string, unknown>, detailed: Record<string, unknown> = {}) => ({
  simple: { intro: empty, problem: empty, role: empty, process: empty, result: empty, learn: empty, ...simple },
  detailed: { d_problem: empty, d_goal: empty, d_role: empty, d_process: empty, d_decision: empty, d_trial: empty, d_feedback: empty, d_result: empty, d_learning: empty, d_next: empty, ...detailed },
});

test("역할: 주어 없는 일지 문장도 본인 행동이면 남긴다 (D111)", () => {
  const { draft: d } = validateStructuredDraft(draft({ role: { text: "저는 설문조사 폼을 만들고 피드백을 받았습니다.", sids: ["s1"] } }), ev);
  assert.ok(d.simple.role.text);
});

test("역할: 근거가 팀 행동뿐이면 여전히 비운다", () => {
  const { draft: d, problems } = validateStructuredDraft(draft({ role: { text: "저는 팀명 후보를 정했습니다.", sids: ["s2"] } }), ev);
  assert.equal(d.simple.role.text, "");
  assert.ok(problems.some((p) => p.includes("role")));
});

test("배운 점·시행착오: 일지 말투(~면 좋겠다, ~하지 못했다)도 근거로 본다", () => {
  const { draft: d } = validateStructuredDraft(draft(
    { learn: { text: "다음에는 저니맵 관점으로 생각해 보면 좋겠다고 느꼈습니다.", sids: ["s3"] } },
    { d_trial: { text: "시간이 부족해 팀명을 결정하지 못했습니다.", sids: ["s4"] } },
  ), ev);
  assert.ok(d.simple.learn.text);
  assert.ok(d.detailed.d_trial.text);
});

test("STAR 사실: 없는 문장ID 와 근거 없는 사실은 버린다", () => {
  const f = cleanStarFacts({ action: [{ fact: "폼 제작", who: "나", sids: ["s1", "x9"] }, { fact: "지어낸 것", who: "나", sids: ["x1"] }], result: "잘못된 값" }, ev);
  assert.deepEqual(f.action, [{ fact: "폼 제작", who: "나", sids: ["s1"] }]);
  assert.deepEqual(f.result, []);
  assert.match(starFactsText(f), /A 행동\n- \(나\) 폼 제작 \[s1\]/);
});
