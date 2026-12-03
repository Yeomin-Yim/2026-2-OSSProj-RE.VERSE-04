import { test } from "node:test";
import assert from "node:assert/strict";
import { formalizeTerms, PORTFOLIO_STYLE, STRUCTURED_DRAFT_PROMPT } from "../../lib/core/index.ts";

test("학교 줄임말을 정식 명칭으로 바꾼다", () => {
  assert.equal(formalizeTerms("개주프에서 글쇼 부스를 준비하고 중피를 받았습니다."), "개인주제 프로젝트에서 글로벌 쇼케이스 부스를 준비하고 중간 피드백을 받았습니다.");
  assert.equal(formalizeTerms("엑시트생 선배를 인터뷰했습니다."), "졸업생 선배를 인터뷰했습니다.");
  assert.equal(formalizeTerms("개주프 프로젝트를 이어 갔습니다."), "개인주제 프로젝트를 이어 갔습니다.");
});
test("코치 별명을 담당 코치로", () => {
  assert.equal(formalizeTerms("볼더에게 피드백을 받았습니다."), "담당 코치에게 피드백을 받았습니다.");
  assert.equal(formalizeTerms("단테가 아이디어를 주셨습니다."), "담당 코치가 아이디어를 주셨습니다.");
  assert.equal(formalizeTerms("선유께 상담을 받았습니다."), "담당 코치께 상담을 받았습니다.");
  // 일반 낱말은 건드리지 않는다
  assert.equal(formalizeTerms("방법을 몰라서 다시 조사했습니다. 선유반 수업"), "방법을 몰라서 다시 조사했습니다. 선유반 수업");
});
test("줄임말이 없으면 그대로", () => {
  assert.equal(formalizeTerms("현장관찰 결과를 정리했습니다."), "현장관찰 결과를 정리했습니다.");
});
test("초안 프롬프트에 공식 문체 규칙이 들어간다", () => {
  assert.ok(STRUCTURED_DRAFT_PROMPT.includes(PORTFOLIO_STYLE));
  assert.ok(PORTFOLIO_STYLE.includes("입학사정관"));
});
