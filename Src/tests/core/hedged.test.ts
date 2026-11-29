import { test } from "node:test";
import assert from "node:assert/strict";
import { hedged } from "../../lib/server/openai.ts";

const wait = (ms: number, signal: AbortSignal, value: string) =>
  new Promise<string>((resolve, reject) => {
    const t = setTimeout(() => resolve(value), ms);
    signal.addEventListener("abort", () => { clearTimeout(t); reject(new Error("aborted")); });
  });

test("꼬리 지연: 첫 요청이 빨리 끝나면 두 번째는 보내지 않는다", async () => {
  let calls = 0;
  const r = await hedged((s) => { calls++; return wait(10, s, "first"); }, 50);
  assert.equal(r, "first");
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(calls, 1);
});

test("꼬리 지연: 첫 요청이 늦으면 두 번째를 보내 먼저 끝난 것을 쓰고, 늦은 쪽은 취소한다", async () => {
  const aborted: number[] = [];
  let n = 0;
  const r = await hedged((s) => {
    const i = n++;
    s.addEventListener("abort", () => aborted.push(i));
    return wait(i === 0 ? 500 : 20, s, i === 0 ? "slow" : "fast");
  }, 30);
  assert.equal(r, "fast");
  assert.deepEqual(aborted.sort(), [0, 1], "끝난 뒤 모두 정리(이긴 쪽 abort 는 아무 일도 안 함)");
});

test("꼬리 지연: 하나가 실패해도 다른 하나가 성공하면 그것을 쓴다", async () => {
  let n = 0;
  const r = await hedged((s) => (n++ === 0 ? Promise.reject(new Error("boom")) : wait(5, s, "ok")), 10);
  assert.equal(r, "ok");
});
