// 포트폴리오 유형 (components/portfolio/purpose.ts, D144) — 실행: cd Src && npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { competencies, figRows, figuresOf, purposeOf, repeatedTags, semesterOf, variantOf } from "../../components/portfolio/purpose.ts";
import { paginate } from "../../components/portfolio/paginate.ts";
import type { FileInfo } from "../../components/portfolio/compose.ts";
import type { PortfolioSource } from "../../lib/core/index.ts";

const file = (id: string, over: Partial<FileInfo> = {}): FileInfo =>
  ({ id, title: id, kind: "photo", recorded_at: "2026-04-01", has_file: true, url: null, is_result: false, ...over });
const src = (id: string, tags: string[]): PortfolioSource =>
  ({ id, title: "프로젝트 " + id, topic: null, start_date: "2026-09-01", end_date: "2026-12-01", overview: {}, records: [], tags });

test("예전 저장본: 상세형은 거캠용, 간단형은 사회진출용으로 열린다 (저장 값은 그대로)", () => {
  assert.equal(purposeOf("detailed"), "gcam");
  assert.equal(purposeOf("simple"), "career");
  assert.equal(variantOf(purposeOf("detailed")), "detailed");
  assert.equal(variantOf("career"), "simple");
});

test("거캠용 사진: 과정·결과로 나뉘고 각 단계 첫 사진만 크게, 고른 순서 유지", () => {
  const files = [file("a"), file("b"), file("c", { is_result: true }), file("d", { kind: "memo", has_file: false })];
  const { figs } = figuresOf({ evidence: ["b", "a", "c", "d"] }, files, "gcam");
  assert.deepEqual(figs.map((f) => [f.file.id, f.stage, f.size]), [["b", "process", "large"], ["a", "process", "small"], ["c", "result", "large"]]);
});

test("사회진출용 사진: 대표 이미지 하나만 크게, 나머지는 최대 4장 · 학생이 정한 배치·캡션이 우선", () => {
  const files = ["a", "b", "c", "d", "e", "f"].map((x) => file(x));
  const r = figuresOf({ evidence: ["a", "b", "c", "d", "e", "f"], cover: "c", captions: { b: "고친 화면" }, layout: { b: "large" } }, files, "career");
  assert.equal(r.hero?.file.id, "c");
  assert.equal(r.hero?.size, "large");
  assert.deepEqual(r.figs.map((f) => f.file.id), ["a", "b", "d", "e"]);
  assert.equal(r.figs[1].caption, "고친 화면");
  assert.equal(r.figs[1].size, "large");
});

test("작은 사진은 두 장씩 한 줄, 큰 사진은 혼자 한 줄", () => {
  const f = (id: string, size: "large" | "small") => ({ file: file(id), caption: "", size, stage: "process" as const, at: "" });
  assert.deepEqual(figRows([f("a", "small"), f("b", "large"), f("c", "small"), f("d", "small"), f("e", "small")]).map((r) => r.map((x) => x.file.id)),
    [["a"], ["b"], ["c", "d"], ["e"]]);
});

test("역량 표: 기록 태그로 확인되는 키워드만, 관련 활동은 대표 프로젝트의 역할 첫 문장", () => {
  const ps = [src("p1", ["설문 조사", "데이터 분석"]), src("p2", ["데이터 분석"])];
  const content = { p1: { role: "설문 문항을 설계했습니다. 그 뒤 분석했습니다." }, p2: { role: "그래프를 그렸습니다.", featured: true } };
  const c = competencies(ps, content, ["리더십", "데이터 분석"]);
  // '리더십'은 어느 기록 태그에도 없어 표에 넣지 않는다 (근거 없는 역량 주장 금지)
  assert.ok(!c.some((x) => x.name === "리더십"));
  assert.equal(c[0].name, "데이터 분석");
  assert.deepEqual(c[0].pids, ["p2", "p1"]); // 대표 프로젝트가 먼저
  assert.equal(c[0].activity, "그래프를 그렸습니다.");
  assert.ok(c.some((x) => x.name === "설문 조사" && x.activity === "설문 문항을 설계했습니다."));
});

test("반복 태그는 두 프로젝트 이상에서 나온 것만", () => {
  assert.deepEqual(repeatedTags([src("p1", ["a", "b"]), src("p2", ["b"])]), [["b", ["p1", "p2"]]]);
});

test("학기 기본값: 3~8월 시작은 1학기, 9월~2월 시작은 2학기", () => {
  assert.equal(semesterOf([{ start_date: "2026-03-02" }]), "2026년 1학기");
  assert.equal(semesterOf([{ start_date: "2026-09-01" }, { start_date: "2026-10-01" }]), "2026년 2학기");
  assert.equal(semesterOf([{ start_date: "2027-01-10" }]), "2026년 2학기");
  assert.equal(semesterOf([{ start_date: null }]), "");
});

test("쪽 배치: 섹션마다 새 쪽, 넘치면 이어지는 쪽, 제목(keep)은 다음 블록과 같은 쪽", () => {
  const h = (id: string) => ({ t: 10, a: 50, b: 30, k: 10, c: 30 } as Record<string, number>)[id] ?? 0;
  const pages = paginate([
    { key: "cover", cover: true, blocks: [] },
    { key: "s1", blocks: [{ id: "t" }, { id: "a" }, { id: "b" }, { id: "k", keep: true }, { id: "c" }] },
  ], h, 100);
  assert.deepEqual(pages.map((p) => [p.section, p.first, p.ids]), [
    ["cover", true, []],
    ["s1", true, ["t", "a", "b"]],
    ["s1", false, ["k", "c"]], // 제목 k(10)는 남은 10에 들어가지만 다음 블록과 떨어지지 않게 다음 쪽으로
  ]);
});

test("사진 자리: 학생이 고른 자리(place)를 따르고, 자리를 고른 사진은 4장 제한과 상관없이 들어간다", async () => {
  const { placeOptions } = await import("../../components/portfolio/purpose.ts");
  const files = ["a", "b", "c", "d", "e", "f", "g"].map((x) => file(x));
  const r = figuresOf({ evidence: files.map((f) => f.id), place: { g: "role", f: "top" } }, files, "career");
  assert.equal(r.figs.find((x) => x.file.id === "g")?.at, "role");
  assert.equal(r.figs.find((x) => x.file.id === "f")?.at, "top");
  // 대표(a) 제외 기본 자리 b,c,d,e 4장 + 자리를 고른 f,g
  assert.deepEqual(r.figs.map((x) => x.file.id).sort(), ["b", "c", "d", "e", "f", "g"]);
  // 고를 수 있는 자리: 기본 · 첫머리 · 각 칸 다음 · 마지막
  const g = placeOptions("gcam").map((o) => o.value);
  assert.deepEqual([g[0], g[1], g[g.length - 1]], ["", "top", "end"]);
  assert.ok(g.includes("d_trial") && g.includes("d_result"));
  assert.ok(placeOptions("career").map((o) => o.value).includes("process"));
});
