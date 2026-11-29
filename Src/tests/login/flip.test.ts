// 실행: cd Src && npm test   (판단기록 D023)
import { test } from "node:test";
import assert from "node:assert/strict";
import { flipFrame, flipWindow, typed } from "../../lib/core/flip/index.ts";

test("점수판: 시작은 이전 글, 끝은 다음 글 그대로", () => {
  assert.equal(flipFrame("CLICK TO", "클릭해서", 0), "CLICK TO");
  assert.equal(flipFrame("CLICK TO", "클릭해서", 1), "클릭해서");
  assert.equal(flipFrame("LOGIN", "로그인", 1), "로그인");
});

test("점수판: 중간에는 칸마다 돌고 있고, 왼쪽 칸이 먼저 멈춘다", () => {
  const mid = flipFrame("LOGIN", "로그인", 0.6, 7);
  assert.equal([...mid][0], "로", "첫 칸은 먼저 멈춤");
  assert.ok(flipWindow(0, 5).stop < flipWindow(4, 5).stop);
  assert.notEqual(mid, "LOGIN");
  assert.notEqual(mid, "로그인");
});

test("점수판: 같은 입력이면 같은 결과(화면 깜빡임 없이 다시 그리기 가능)", () => {
  assert.equal(flipFrame("CLICK TO", "클릭해서", 0.4, 3), flipFrame("CLICK TO", "클릭해서", 0.4, 3));
});

test("점수판: 한글로 바뀌는 칸은 한글로 돈다", () => {
  const f = flipFrame("AB", "가나", 0.5, 1);
  for (const ch of f) assert.ok(/[가-힣A-Z0-9]/.test(ch));
  const g = flipFrame("가나", "AB", 0.5, 1);
  assert.ok(g.length > 0);
});

test("한 글자씩 찍기", () => {
  assert.equal(typed("HELLO!", 0), "");
  assert.equal(typed("HELLO!", 46), "H");
  assert.equal(typed("반가워요", 10_000), "반가워요");
});
