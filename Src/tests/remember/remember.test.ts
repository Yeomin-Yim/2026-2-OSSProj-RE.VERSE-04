// 실행: cd Src && npm test   (판단기록 D027)
import { test } from "node:test";
import assert from "node:assert/strict";
import { sessionCookieOptions, shouldRemember } from "../../lib/core/remember/index.ts";

test("표시가 없거나 1이면 유지, 0이면 유지 안 함", () => {
  assert.equal(shouldRemember(undefined), true);
  assert.equal(shouldRemember("1"), true);
  assert.equal(shouldRemember("0"), false);
});

test("유지: 쿠키 수명을 그대로 둔다", () => {
  const o = { maxAge: 400 * 86400, path: "/", sameSite: "lax" };
  assert.deepEqual(sessionCookieOptions(o, true), o);
});

test("유지 안 함: 수명을 빼서 브라우저를 닫으면 사라지는 쿠키로", () => {
  const o = { maxAge: 400 * 86400, expires: new Date(Date.now() + 1e10), path: "/", httpOnly: false };
  const r = sessionCookieOptions(o, false)!;
  assert.equal("maxAge" in r, false);
  assert.equal("expires" in r, false);
  assert.equal(r.path, "/");
});

test("유지 안 함이어도 지우기용 쿠키(로그아웃)는 그대로", () => {
  const del = { maxAge: 0, path: "/" };
  assert.deepEqual(sessionCookieOptions(del, false), del);
  const past = { expires: new Date(0), path: "/" };
  assert.deepEqual(sessionCookieOptions(past, false), past);
});
