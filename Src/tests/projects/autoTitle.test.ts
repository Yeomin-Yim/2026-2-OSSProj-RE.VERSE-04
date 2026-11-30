import { test } from "node:test";
import assert from "node:assert/strict";
import { autoTitle } from "../../lib/core/projects/autoTitle.ts";

test("메모 이름: 첫 줄, 길면 자르기", () => {
  assert.equal(autoTitle("memo", { text: "\n  팀 회의 정리\n둘째 줄" }), "팀 회의 정리");
  assert.equal(autoTitle("memo", { text: "가".repeat(40) }).length, 30);
  assert.equal(autoTitle("memo", { text: "   " }), "노트");
});

test("링크 이름: 사이트 + 마지막 경로", () => {
  assert.equal(autoTitle("link", { url: "https://www.youtube.com/watch?v=abc" }), "youtube.com · watch");
  assert.equal(autoTitle("link", { url: "notion.so/team/%EA%B8%B0%ED%9A%8D%EC%84%9C" }), "notion.so · 기획서");
  assert.equal(autoTitle("link", { url: "https://github.com/" }), "github.com");
  assert.equal(autoTitle("link", { url: "https://example.com/files/report.pdf" }), "example.com · report");
});
