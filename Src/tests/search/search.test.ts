import { test } from "node:test";
import assert from "node:assert/strict";
import { excerpt, searchAll, splitMatch, type SearchIndex } from "../../lib/core/index.ts";

const index: SearchIndex = {
  projects: [
    { id: "p1", title: "비건 정보 팀 프로젝트", topic: "설문으로 시작한 비건 지도" },
    { id: "p2", title: "베이킹 e북 개주프", topic: null },
  ],
  records: [
    { id: "r1", project_id: "p1", title: "1차 회의록", sentences: ["역할을 나눴다.", "친구들에게 설문을 돌리기로 했다.", "설문 문항은 다섯 개."] },
    { id: "r2", project_id: "p2", title: "설문 결과 정리", sentences: ["설문 응답 30개"] },
    { id: "r3", project_id: "p2", title: "레시피 메모", sentences: ["버터 대신 오일"] },
  ],
  notes: [{ id: "n1", title: "다음 할 일", body: "설문 결과를 그래프로 그리기" }],
};

test("검색: 프로젝트 → 자료 → 자료 내용 → 연결 노트 순, 링크는 그 자료/노트를 연다", () => {
  const hits = searchAll(index, "설문");
  assert.deepEqual(hits.map((h) => h.group), ["프로젝트", "자료", "자료 내용", "진로탐색 노트"]);
  assert.equal(hits[1].href, "/projects/p2?record=r2");
  assert.equal(hits[2].href, "/projects/p1?record=r1");
  assert.equal(hits[2].label, "친구들에게 설문을 돌리기로 했다.");
  assert.equal(hits[2].sub, "비건 정보 팀 프로젝트 · 1차 회의록");
  assert.equal(hits[3].href, "/graph?note=n1");
});

test("검색: 제목에서 찾은 자료는 문장으로 또 나오지 않고, 한 자료의 문장은 하나만", () => {
  const hits = searchAll(index, "설문");
  assert.equal(hits.filter((h) => h.key.endsWith("r2")).length, 1);
  assert.equal(hits.filter((h) => h.key === "sr1").length, 1);
});

test("검색: 대소문자·여러 칸 공백 무시, 빈 검색어는 결과 없음", () => {
  assert.equal(searchAll(index, "E북")[0].label, "베이킹 e북 개주프");
  assert.equal(searchAll(index, "버터  대신").length, 1);
  assert.deepEqual(searchAll(index, "   "), []);
  assert.deepEqual(searchAll(index, "없는말"), []);
});

test("검색: 한 그룹이 많아도 다른 그룹 결과가 밀려나지 않는다", () => {
  const many: SearchIndex = {
    projects: Array.from({ length: 20 }, (_, i) => ({ id: "p" + i, title: "설문 " + i, topic: null })),
    records: [{ id: "r", project_id: "p0", title: "x", sentences: ["설문"] }],
    notes: [{ id: "n", title: "설문 노트", body: "" }],
  };
  const hits = searchAll(many, "설문");
  assert.equal(hits.length, 12);
  assert.ok(hits.some((h) => h.group === "자료 내용"));
  assert.ok(hits.some((h) => h.group === "진로탐색 노트"));
});

test("발췌: 긴 문장은 일치한 곳 앞뒤만 남기고 …, 강조 구간 나누기", () => {
  const long = "가".repeat(80) + "설문" + "나".repeat(80);
  const e = excerpt(long, "설문");
  assert.ok(e.startsWith("…") && e.endsWith("…") && e.includes("설문"));
  assert.ok(e.length < 70);
  assert.deepEqual(splitMatch("A설문b설문", "설문"), [
    { text: "A", hit: false }, { text: "설문", hit: true }, { text: "b", hit: false }, { text: "설문", hit: true },
  ]);
});
