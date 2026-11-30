import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanHints, matchHints, nameSimilarity } from "../../lib/core/gcam-import/hints.ts";

test("프로젝트 이름 힌트: 정리 · 닮은 제목만 학생 말로 (D100)", () => {
  assert.deepEqual(cleanHints(["  비건 지도 ", "비건 지도", "", "개주프"]), ["비건 지도", "개주프"]);
  assert.ok(nameSimilarity("비건 정보 접근성 팀 프로젝트", "비건 지도 만들기") > 0);
  const m = matchHints(["비건 정보 접근성 팀 프로젝트", "나를 찾는 여정 개인주제 프로젝트"], ["비건 정보 지도", "나를 찾는 여정", "로봇 동아리"]);
  assert.equal(m.get("나를 찾는 여정 개인주제 프로젝트"), "나를 찾는 여정");
  assert.equal(m.get("비건 정보 접근성 팀 프로젝트"), "비건 정보 지도");
  assert.ok(![...m.values()].includes("로봇 동아리"));
});
