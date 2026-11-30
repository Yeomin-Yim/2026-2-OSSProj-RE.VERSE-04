import { test } from "node:test";
import assert from "node:assert/strict";
import { DETAILED_KEYS, SIMPLE_KEYS, STRUCTURED_DRAFT_SCHEMA, validateStructuredDraft } from "../../lib/core/portfolio/structured.ts";
import { draftTexts, edit, fillMissing, refill } from "../../components/portfolio/compose.ts";
import type { PortfolioSource } from "../../lib/core/portfolio/draft.ts";

const source: PortfolioSource = { id: "p1", title: "교내 공간 개선", topic: "이동 동선", start_date: null, end_date: null,
  overview: {}, records: [{ id: "r1", title: "회의", text: "우리 팀은 이동 동선을 관찰했다. 나는 안내문 문구를 수정했다. 안내문을 완성했다." }], tags: [] };
const evidence = new Map([["S1", "우리 팀은 이동 동선을 관찰했다."], ["S2", "나는 안내문 문구를 수정했다."],
  ["S3", "안내문을 완성했다."], ["S4", "다음 주 설문을 진행할 예정이다."]]);
const blank = () => ({ text: "", sids: [] as string[] });
const raw = () => ({ simple: Object.fromEntries(SIMPLE_KEYS.map((k) => [k, blank()])),
  detailed: Object.fromEntries(DETAILED_KEYS.map((k) => [k, blank()])) });

test("구조화 출력 스키마가 현재 화면의 6개·10개 글 항목과 일치한다", () => {
  assert.deepEqual(STRUCTURED_DRAFT_SCHEMA.properties.simple.required, [...SIMPLE_KEYS]);
  assert.deepEqual(STRUCTURED_DRAFT_SCHEMA.properties.detailed.required, [...DETAILED_KEYS]);
});

test("근거 없는 ID·새 수치·팀 활동의 개인 귀속·계획의 완료 표현을 버린다", () => {
  const input = raw();
  input.simple.problem = { text: "이동 동선을 관찰했습니다.", sids: ["S1", "OTHER"] };
  input.simple.role = { text: "저는 이동 동선을 관찰했습니다.", sids: ["S1"] };
  input.simple.process = { text: "다음 주 설문을 진행했습니다.", sids: ["S4"] };
  input.simple.result = { text: "응답자 120명을 분석했습니다.", sids: ["S3"] };
  const out = validateStructuredDraft(input, evidence).draft.simple;
  assert.deepEqual(out.problem.sids, ["S1"]);
  assert.equal(out.role.text, "");
  assert.equal(out.process.text, "");
  assert.equal(out.result.text, "");
});

test("한 호출의 간단형·상세형을 화면 항목에 바로 배치하고 직접 수정은 지킨다", () => {
  const input = raw();
  input.simple.role = { text: "저는 안내문 문구를 수정했습니다.", sids: ["S2"] };
  input.simple.result = { text: "안내문을 완성했습니다.", sids: ["S3"] };
  input.detailed.d_role = { text: "저는 안내문 문구를 수정했습니다. 문구를 다시 확인했습니다.", sids: ["S2"] };
  const structured = draftTexts(validateStructuredDraft(input, evidence).draft);
  const simple = fillMissing(undefined, source, "simple", { structured });
  const detailed = fillMissing(simple, source, "detailed", { structured });
  assert.equal(simple.role, "저는 안내문 문구를 수정했습니다.");
  assert.equal(simple._src?.role, "ai");
  assert.equal(detailed.d_role, structured.detailed.d_role);
  assert.equal(detailed.result, simple.result);
  const changed = edit(detailed, "role", "학생이 직접 고친 글");
  assert.equal(refill(changed, source, "simple", { structured }).role, "학생이 직접 고친 글");
});

test("빈 기록과 잘못된 응답은 빈 AI 항목으로 정리하고 화면은 기존 발췌로 복구한다", () => {
  const out = validateStructuredDraft({ simple: null, detailed: {} }, new Map());
  assert.ok(SIMPLE_KEYS.every((k) => out.draft.simple[k].text === ""));
  const filled = fillMissing(undefined, { ...source, topic: null, overview: {}, records: [] }, "simple", { structured: draftTexts(out.draft) });
  assert.ok(SIMPLE_KEYS.every((k) => filled[k] === ""));
});

test("회귀: 메타 문구와 '수정했다'만으로 만든 결정은 비운다", () => {
  const ev = new Map([["s1", "나는 안내문 문구를 수정했다."], ["s2", "발표를 마쳤다."]]);
  const mk = (d_decision: string, d_result: string) => ({
    simple: {}, detailed: { d_decision: { text: d_decision, sids: ["s1"] }, d_result: { text: d_result, sids: ["s2"] } },
  });
  const { draft } = validateStructuredDraft(mk("저는 안내문 문구를 수정하기로 결정했습니다.", "다른 성과나 변화는 기록에서 확인되지 않았습니다."), ev);
  assert.equal(draft.detailed.d_decision.text, "");
  assert.equal(draft.detailed.d_result.text, "");
});

test("주어 없는 학생 일지는 '저는'으로 써도 지키고, 팀·남의 행동만 있으면 비운다 (D058)", () => {
  const evidence = new Map([["S1", "오늘은 나만의 레시피를 구상했다."], ["S2", "팀원이 발표 자료를 만들었다."]]);
  const empty = { text: "", sids: [] };
  const simple = { intro: empty, problem: empty, role: { text: "저는 나만의 레시피를 구상했습니다.", sids: ["S1"] }, process: { text: "저는 발표 자료를 만들었습니다.", sids: ["S2"] }, result: empty, learn: empty };
  const detailed = Object.fromEntries(["d_problem", "d_goal", "d_role", "d_process", "d_decision", "d_trial", "d_feedback", "d_result", "d_learning", "d_next"].map((k) => [k, empty]));
  const { draft, problems } = validateStructuredDraft({ simple, detailed }, evidence);
  assert.equal(draft.simple.role.text, "저는 나만의 레시피를 구상했습니다.");
  assert.equal(draft.simple.process.text, "");
  assert.ok(problems.some((p) => p.includes("simple.process") && p.includes("주체")));
});

test("인용 문장에 없는 토큰이라도 같은 기록에 있으면 근거를 덧붙여 지키고, 기록 어디에도 없으면 비운다 (D058)", () => {
  const evidence = new Map([["S1", "회고 사이트에 한 일을 정리했다."], ["S2", "PPT 형태를 잡았다."], ["S3", "오늘은 아쉬웠다. 더 해야겠다."]]);
  const empty = { text: "", sids: [] as string[] };
  const simple = { intro: { text: "회고 사이트와 PPT를 정리한 프로젝트입니다.", sids: ["S1"] }, problem: empty, role: empty,
    process: { text: "Figma로 시안을 만들었습니다.", sids: ["S1"] }, result: empty, learn: { text: "더 준비해야겠다고 느꼈습니다.", sids: ["S3"] } };
  const detailed = Object.fromEntries(DETAILED_KEYS.map((k) => [k, empty]));
  const { draft } = validateStructuredDraft({ simple, detailed }, evidence);
  assert.equal(draft.simple.intro.text, "회고 사이트와 PPT를 정리한 프로젝트입니다.");
  assert.deepEqual(draft.simple.intro.sids, ["S1", "S2"]);
  assert.equal(draft.simple.process.text, "", "기록에 없는 Figma 는 비운다");
  assert.equal(draft.simple.learn.text, "더 준비해야겠다고 느꼈습니다.", "'~해야겠다·아쉬웠다'도 배움 근거");
});

test("기록·프로젝트 제목에 있는 토큰은 지어낸 말이 아니다 (D058)", () => {
  const evidence = new Map([["S1", "회고 사이트에 한 일을 정리했다."]]);
  const empty = { text: "", sids: [] as string[] };
  const simple = { intro: { text: "회고 사이트와 PPT를 정리했습니다.", sids: ["S1"] }, problem: empty, role: empty, process: empty, result: empty, learn: empty };
  const detailed = Object.fromEntries(DETAILED_KEYS.map((k) => [k, empty]));
  assert.equal(validateStructuredDraft({ simple, detailed }, evidence).draft.simple.intro.text, "");
  assert.equal(validateStructuredDraft({ simple, detailed }, evidence, "회고 사이트 정리, PPT 형태 잡기").draft.simple.intro.text, "회고 사이트와 PPT를 정리했습니다.");
});
