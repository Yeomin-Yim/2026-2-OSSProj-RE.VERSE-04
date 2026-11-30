import { test } from "node:test";
import assert from "node:assert/strict";
import { carryPages, groupByPage, pageText, toPagedSentences, toSentences } from "../../lib/core/index.ts";

const item = (str: string, x: number, y: number, extra: { width?: number; fontSize?: number; hasEOL?: boolean } = {}) => ({
  str, x, y, width: extra.width ?? str.length * 10, fontSize: extra.fontSize ?? 10, hasEOL: extra.hasEOL ?? false,
});

test("PDF 글 조각: 글상자가 바뀌면(높이가 다르면) 줄을 나눈다 — PPT PDF 의 '막연합니다미래에' 붙음", () => {
  const text = pageText([item("진로는 아직 막연합니다", 100, 500), item("미래에 무엇이 필요할지", 100, 480)]);
  assert.equal(text, "진로는 아직 막연합니다\n미래에 무엇이 필요할지");
});

test("PDF 글 조각: 같은 줄의 조각은 붙이고, 틈이 넓으면 띄어 쓴다", () => {
  assert.equal(pageText([item("문제", 0, 100, { width: 20 }), item("해결", 20, 100)]), "문제해결");
  assert.equal(pageText([item("문제", 0, 100, { width: 20 }), item("해결", 30, 100)]), "문제 해결");
});

test("PDF 글 조각: 멀리 떨어진 글상자는 빈 줄로 나누고, 줄 끝 표시(hasEOL)도 지킨다", () => {
  const text = pageText([item("제목", 0, 700, { hasEOL: true }), item("", 0, 700, { hasEOL: true }), item("본문 첫 줄", 0, 600), item("같은 높이 다른 상자", 0, 600)]);
  assert.equal(text, "제목\n\n본문 첫 줄\n같은 높이 다른 상자");
});

test("쪽별 문장: 번호는 이어지고 문장마다 쪽 번호가 붙는다. 빈 쪽은 건너뛴다", () => {
  const s = toPagedSentences(["첫 쪽 문장이다. 둘째 문장.", "", "셋째 쪽이다."], 7, 1);
  assert.deepEqual(s.map((x) => [x.sid, x.page]), [["N7·V1·S1", 1], ["N7·V1·S2", 1], ["N7·V1·S3", 3]]);
  assert.equal(s[2].nl, true);
});

test("본문 수정: 같은 문장은 이전 버전의 쪽 번호를 이어받고, 새 문장은 쪽이 없다", () => {
  const prev = toPagedSentences(["가 문장이다.", "나 문장이다."], 1, 1);
  const next = carryPages(toSentences("나 문장이다.\n새로 쓴 문장.", 1, 2), prev);
  assert.deepEqual(next.map((x) => x.page), [2, undefined]);
});

test("화면용 쪽 묶음: 쪽이 바뀌는 곳에서 나눈다", () => {
  const groups = groupByPage(toPagedSentences(["가. 나.", "다."], 1, 1));
  assert.deepEqual(groups.map((g) => g.page), [1, 2]);
  assert.deepEqual(groupByPage(toSentences("쪽 없음.", 1, 1)).map((g) => g.page), [null]);
});

test("DOCX 미리보기: javascript: 같은 링크는 지우고 http·mailto 는 남긴다", async () => {
  const { safeLinks } = await import("../../lib/core/index.ts");
  assert.equal(safeLinks('<a href="javascript:alert(1)">x</a>'), "<a>x</a>");
  assert.equal(safeLinks("<a HREF=' JavaScript:x'>x</a>"), "<a>x</a>");
  assert.equal(safeLinks('<a href="https://a.kr">x</a><a href="mailto:a@b.c">y</a>'), '<a href="https://a.kr">x</a><a href="mailto:a@b.c">y</a>');
});

test("링크 페이지: og 제목·소개를 먼저, 없으면 <title>·description. 문자 참조를 푼다 (D071)", async () => {
  const { parseLinkMeta } = await import("../../lib/core/index.ts");
  const a = parseLinkMeta(`<html><head><title>그냥 제목</title><meta content="캔바 &amp; 포스터" property="og:title"><meta name='description' content='비건 식당 지도 &#39;시안&#39;'></head>`);
  assert.deepEqual(a, { title: "캔바 & 포스터", description: "비건 식당 지도 '시안'" });
  const b = parseLinkMeta("<title>\n  RE:Cord   소개 \n</title>");
  assert.deepEqual(b, { title: "RE:Cord 소개", description: "" });
});

test("링크 페이지: 서버가 열면 안 되는 내부 주소를 가린다 (D071)", async () => {
  const { isPrivateAddress, htmlCharset } = await import("../../lib/core/index.ts");
  for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.0.10", "172.20.1.1", "169.254.169.254", "::1", "fd00::1", "::ffff:10.0.0.1"]) assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ["8.8.8.8", "142.250.1.1", "2606:4700::1111"]) assert.equal(isPrivateAddress(ip), false, ip);
  assert.equal(htmlCharset("text/html; charset=EUC-KR", ""), "euc-kr");
  assert.equal(htmlCharset(null, '<meta charset="ks_c_5601-1987">'), "euc-kr");
});
