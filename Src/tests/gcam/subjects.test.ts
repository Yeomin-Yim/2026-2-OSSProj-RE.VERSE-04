import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalSubjects } from "../../lib/core/gcam-import/subjects.ts";

test("과목 이름표 OCR 흔들림은 많이 나온 이름으로, 진짜 다른 과목은 그대로 (D102)", () => {
  const seen = [...Array(19).fill("글말랩"), "글맬랩", "글랩랩", "글랩랩", "글말럽", "글맵탑", "글말탭", "글말탑", "글맙랩", ...Array(8).fill("실전영어")];
  const m = canonicalSubjects(seen);
  for (const v of ["글맬랩", "글랩랩", "글말럽", "글맵탑", "글말탭", "글말탑", "글맙랩"]) assert.equal(m.get(v), "글말랩", v);
  assert.equal(m.has("실전영어"), false);
  // 2글자 과목(국어·영어)은 건드리지 않는다
  assert.equal(canonicalSubjects(["국어", "국어", "국어", "영어"]).size, 0);
  // 기존 프로젝트 이름이 있으면 그쪽으로
  assert.equal(canonicalSubjects(["글맬랩"], ["글말랩"]).get("글맬랩"), "글말랩");
});
