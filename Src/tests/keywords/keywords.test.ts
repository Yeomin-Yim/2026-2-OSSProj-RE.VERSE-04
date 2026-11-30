import { test } from "node:test";
import assert from "node:assert/strict";
import {
  axisWeights,
  buildStudentEvidence,
  buildAxes,
  cleanAxes,
  cleanCanonical,
  cosine,
  expandRelated,
  forGraph,
  forRecommend,
  MIN_TOTAL,
  patternWords,
  profileWeights,
  scoreProfiles,
  extractCandidates,
  filterProjectRecords,
  keywordCode,
  keywordFingerprint,
  pickCandidates,
  resolve,
  reusableStop,
  sameMeaningByForm,
  screen,
  toNoun,
  type AiJudgment,
  type AliasMemo,
  type DictKeyword,
  type Scored,
  type Vec,
} from "../../lib/core/index.ts";
import { runKeywordPipeline, type CachedAlias, type Deps, type JudgeInput, type KeywordStore } from "../../lib/server/keywords/pipeline.ts";
import { judgePrompt } from "../../lib/server/keywords/judge.ts";

// ───────── 가짜 임베딩: 글자 1·2-gram 을 128칸에 해시. 표기가 비슷하면 가깝다 ─────────
const DIM = 128;
function fakeVec(text: string): Vec {
  const v = new Array(DIM).fill(0);
  const t = text.replace(/\s+/g, "");
  const bump = (s: string) => {
    let h = 0;
    for (const ch of s) h = (h * 31 + ch.codePointAt(0)!) % 100003;
    v[h % DIM] += 1;
  };
  for (let i = 0; i < t.length; i++) {
    bump(t[i]);
    if (i + 1 < t.length) bump(t.slice(i, i + 2));
  }
  return v;
}

function memoryStore(): KeywordStore & { dict: DictKeyword[]; aliases: Map<string, CachedAlias>; learned: number } {
  const s = {
    dict: [] as DictKeyword[],
    aliases: new Map<string, CachedAlias>(),
    learned: 0,
    contexts: new Map<string, CachedAlias>(),
    contextCache: true, // 이 가짜 저장소는 문맥 판정 캐시가 있다 (0015 적용 후의 동작)
    async loadDictionary() { return [...s.dict]; },
    async loadAliasDecisions(surfaces: string[]) {
      return new Map(surfaces.filter((x) => s.aliases.has(x)).map((x) => [x, s.aliases.get(x)!]));
    },
    async loadContextDecisions(keys: string[]) {
      return new Map(keys.filter((x) => s.contexts.has(x)).map((x) => [x, s.contexts.get(x)!]));
    },
    async loadAliases(surfaces: string[]) {
      return new Map(surfaces.filter((x) => s.aliases.has(x)).map((x) => [x, s.aliases.get(x)!]));
    },
    async saveEmbeddings(items: { surface: string; vector: Vec }[]) {
      for (const i of items) if (!s.aliases.has(i.surface)) s.aliases.set(i.surface, { surface: i.surface, decision: null, keyword_id: null, context_free: true, vector: i.vector });
    },
    async learn(created: { canonical: string; category: DictKeyword["category"]; vector: Vec; axes: string[] }[], aliases: { surface: string; decision: "keyword" | "stop"; canonical: string | null; context_free: boolean }[], axesFor: { canonical: string; axes: string[] }[] = [], contexts: { key: string; surface: string; decision: "keyword" | "stop"; canonical: string | null }[] = []) {
      s.learned++;
      for (const c of created) {
        if (!s.dict.some((d) => d.canonical.toLowerCase() === c.canonical.toLowerCase())) {
          s.dict.push({ id: s.dict.length + 1, canonical: c.canonical, category: c.category, vector: c.vector, axes: c.axes });
        }
      }
      for (const f of axesFor) {
        const d = s.dict.find((x) => x.canonical === f.canonical);
        if (d && !d.axes?.length) d.axes = f.axes;
      }
      for (const a of aliases) {
        const kw = s.dict.find((d) => d.canonical === a.canonical);
        const prev = s.aliases.get(a.surface);
        s.aliases.set(a.surface, { surface: a.surface, decision: a.decision, keyword_id: kw?.id ?? null, context_free: a.context_free, vector: prev?.vector ?? null });
      }
      for (const c of contexts) s.contexts.set(c.key, { surface: c.surface, decision: c.decision,
        keyword_id: s.dict.find((d) => d.canonical === c.canonical)?.id ?? null, context_free: true, vector: null });
      return new Map(s.dict.map((d) => [d.canonical, d.id]));
    },
  };
  return s;
}

/** 가짜 AI: 표현을 정해 둔 규칙으로 판정하고, 호출 기록을 남긴다 */
function fakeJudge(rules: Record<string, Partial<AiJudgment>>, calls: JudgeInput[]) {
  return async (input: JudgeInput) => {
    calls.push(input);
    const judgments: AiJudgment[] = input.items.map((it) => ({
      id: it.id,
      decision: "drop",
      keyword: it.text,
      category: "activity",
      importance: "medium",
      context_free: true,
      axes: [],
      ...rules[it.text],
    }));
    return { judgments, usage: { input_tokens: 100, output_tokens: 20, model: "fake", ms: 1 } };
  };
}

const deps = (store: KeywordStore, judge: Deps["judge"]): Deps => ({
  store,
  embed: async (texts) => ({ vectors: texts.map(fakeVec), tokens: texts.length }),
  judge,
});

const S = (sid: string, text: string) => ({ sid, text, hash: sid + text });

// ───────── ② 후보 추출 ─────────

test("명사 모양: 조사·하다를 떼고, 동사는 빼고, 받침 없는 명사는 자르지 않는다", () => {
  assert.equal(toNoun("데이터를"), "데이터");
  assert.equal(toNoun("분석했다"), "분석");
  assert.equal(toNoun("설문조사에서"), "설문조사");
  assert.equal(toNoun("만들었다"), null);
  assert.equal(toNoun("고양이"), "고양이"); // '이'로 끝나는 명사 목록
  assert.equal(toNoun("느낌이"), "느낌");
  assert.equal(toNoun("전문가"), "전문가"); // '가'로 끝나는 직업 명사
  assert.equal(toNoun("정보가"), "정보");
  assert.equal(toNoun("전자회로를"), "전자회로");
  assert.equal(toNoun("지도"), "지도"); // '도'는 단독으로 나온 적이 있을 때만 뗀다
  assert.equal(toNoun("역할"), "역할"); // '할' 앞이 한 글자면 하다 활용이 아니다
  assert.equal(toNoun("분석해"), "분석");
  assert.equal(toNoun("때에는"), null);
  assert.equal(toNoun("묻는"), null);
  assert.equal(toNoun("살펴보고"), null);
  assert.equal(toNoun("통계적인"), "통계적");
  assert.equal(toNoun("Python"), "Python");
  assert.equal(toNoun("3D"), "3D");
});

test("후보: 쉼표로 나열된 말은 명사구로 묶지 않고, '-적' 꾸밈말은 명사구 앞자리로만 쓴다", () => {
  const c = extractCandidates([S("S1", "가구, 신발, 가방을 디자인한다."), S("S2", "통계적인 사고방식을 기른다.")]);
  const s = new Set(c.map((x) => x.surface));
  assert.ok(s.has("가구") && s.has("신발") && !s.has("가구 신발"));
  assert.ok(s.has("통계적 사고방식") && !s.has("통계적"));
});

test("후보: 명사와 붙은 명사구를 뽑고, 불용어는 빼고, 문장 ID 를 모은다", () => {
  const c = extractCandidates([
    S("S1", "이번 프로젝트에서 급식 잔반 데이터 분석을 진행했다."),
    S("S2", "Python으로 데이터 분석 그래프를 만들었다."),
  ]);
  const by = new Map(c.map((x) => [x.surface, x]));
  assert.ok(by.has("데이터 분석"));
  assert.deepEqual(by.get("데이터 분석")!.sids, ["S1", "S2"]);
  assert.ok(by.has("python"));
  assert.ok(!by.has("이번") && by.has("프로젝트") && !by.has("진행"));
  assert.equal(c[0].count >= c.at(-1)!.count, true); // 많이 나온 순서
});

// ───────── ②③ 임베딩 선택 · 거름망 ─────────

const unit = (...xs: number[]) => xs;
const scored = (surface: string, vector: Vec, relevance = 0.5): Scored => ({ surface, display: surface, sids: ["S1"], count: 1, vector, relevance });

test("KeyBERT+MMR: 관련 낮은 후보는 버리고, 거의 같은 후보는 하나만 고른다", () => {
  const doc = unit(1, 1, 0);
  const vectors = new Map<string, Vec>([
    ["데이터 분석", unit(1, 0.9, 0)],
    ["데이터분석", unit(1, 0.92, 0)], // 거의 같음
    ["설문 조사", unit(0.6, 1, 0.1)],
    ["날씨", unit(0, 0, 1)], // 관련 없음
  ]);
  const cands = [...vectors.keys()].map((surface) => ({ surface, display: surface, sids: ["S1"], count: 1 }));
  const picked = pickCandidates(cands, vectors, doc, 2, { minRelevance: 0.2, mmrLambda: 0.5 });
  const names = picked.map((p) => p.surface);
  assert.equal(names.length, 2);
  assert.ok(names.includes("설문 조사"));
  assert.ok(!names.includes("날씨"));
  assert.ok(!(names.includes("데이터 분석") && names.includes("데이터분석")));
});

test("거름망: 처리 이력 → 불용어 → 사전 유사도 순서, 문맥 의존 표현은 다시 묻는다", () => {
  const dict: DictKeyword[] = [
    { id: 1, canonical: "데이터 분석", category: "activity", vector: unit(1, 0, 0) },
    { id: 2, canonical: "설문 조사", category: "activity", vector: unit(0, 1, 0) },
  ];
  const aliases = new Map<string, AliasMemo>([
    ["이번", { surface: "이번", decision: "stop", keyword_id: null, context_free: true }],
    ["자료 분석", { surface: "자료 분석", decision: "keyword", keyword_id: 1, context_free: true }],
    ["모델", { surface: "모델", decision: "keyword", keyword_id: 2, context_free: false }],
  ]);
  const v = screen(
    [
      scored("이번", unit(0, 0, 1)),
      scored("자료 분석", unit(0, 0, 1)),
      scored("모델", unit(0, 0, 1)),
      scored("데이터분석", unit(0.99, 0.05, 0)),
      scored("인터뷰", unit(0.5, 0.5, 0.7)),
    ],
    aliases,
    dict,
  );
  assert.deepEqual(v.map((x) => x.kind), ["drop", "known", "ambiguous", "known", "ambiguous"]);
  assert.equal(v[1].kind === "known" && v[1].how, "alias");
  assert.equal(v[3].kind === "known" && v[3].keyword.canonical, "데이터 분석");
  assert.ok(v[4].kind === "ambiguous" && v[4].nearest.length === 0); // 0.6 미만은 보여 주지 않는다
});

// ───────── ④ AI 판정 검증 ─────────

test("AI 판정 검증: 없는 ID·보여 주지 않은 키워드·이상한 값은 코드가 바로잡는다", () => {
  const dict: DictKeyword[] = [{ id: 1, canonical: "데이터 분석", category: "activity", vector: unit(1, 0) }];
  const amb = (s: string, sids = ["S1"]) => ({ kind: "ambiguous" as const, cand: { ...scored(s, unit(0.7, 0.7)), sids }, nearest: [{ keyword: dict[0], sim: 0.8 }] });
  const a = amb("자료분석", ["S1"]), b = amb("데이터 정리", ["S2"]), c = amb("이번 주"), d = amb("파이썬"), e = amb("빠진것");
  const asked = [a, b, c, d, e].map((verdict, i) => ({ id: `c${i + 1}`, verdict }));
  const judgments: AiJudgment[] = [
    { id: "c1", decision: "existing", keyword: "데이터 분석", category: "activity", importance: "high", context_free: true },
    { id: "c2", decision: "existing", keyword: "데이터 분석", category: "x", importance: "???", context_free: true },
    { id: "c3", decision: "drop", keyword: "", category: "topic", importance: "low", context_free: true },
    { id: "c4", decision: "new", keyword: "  Python ", category: "tech", importance: "medium", context_free: true },
    { id: "c9", decision: "new", keyword: "유령", category: "tech", importance: "low", context_free: true },
  ];
  const r = resolve([a, b, c, d, e], asked, judgments, dict);
  const names = r.keywords.map((k) => k.canonical).sort();
  assert.deepEqual(names, ["Python", "데이터 분석"]);
  const data = r.keywords.find((k) => k.canonical === "데이터 분석")!;
  assert.deepEqual(data.sids.sort(), ["S1", "S2"]); // 두 후보가 한 키워드로 합쳐짐
  assert.equal(data.importance, "high");
  assert.deepEqual(r.created, [{ canonical: "Python", category: "tech", axes: [] }]);
  assert.ok(r.problems.some((p) => p.includes("c9")));
  assert.equal(r.stats.ai_missing, 1); // c5 는 답이 없음 → 배우지 않음
  assert.ok(!r.learn.some((l) => l.surface === "빠진것"));
  assert.ok(r.learn.some((l) => l.surface === "이번 주" && l.decision === "stop"));
  assert.equal(cleanCanonical("  데이터   분석 ."), "데이터 분석");
  assert.equal(cleanCanonical("가".repeat(31)), null);
});

// ───────── 전체 흐름 ─────────

const RECORD = [
  S("N1·V1·S1", "급식 잔반 데이터를 반별로 모았다."),
  S("N1·V1·S2", "Python으로 잔반 데이터를 분석했다."),
  S("N2·V1·S1", "학생 설문조사를 진행했고 잔반 그래프를 만들었다."),
];
const RULES: Record<string, Partial<AiJudgment>> = {
  "잔반": { decision: "new", keyword: "급식 잔반", category: "topic", importance: "high" },
  "급식 잔반": { decision: "new", keyword: "급식 잔반", category: "topic", importance: "high" },
  "잔반 데이터": { decision: "new", keyword: "급식 잔반", category: "topic", importance: "high" },
  "Python": { decision: "new", keyword: "Python", category: "tech", importance: "medium" },
  "설문조사": { decision: "new", keyword: "설문 조사", category: "activity", importance: "medium" },
  "그래프": { decision: "new", keyword: "데이터 시각화", category: "activity", importance: "low" },
  "데이터": { decision: "new", keyword: "데이터 분석", category: "activity", importance: "high" },
};

test("파이프라인: 처음엔 AI 가 판정하고, 같은 기록을 다시 돌리면 AI 를 부르지 않는다", async () => {
  const store = memoryStore();
  const calls: JudgeInput[] = [];
  const d = deps(store, fakeJudge(RULES, calls));

  const first = await runKeywordPipeline({ mode: "student", title: "급식 잔반 줄이기", sentences: RECORD }, d);
  assert.equal(calls.length, 1);
  assert.ok(first.stats.ai_sent > 0);
  const names = first.keywords.map((k) => k.canonical);
  assert.ok(names.includes("급식 잔반") && names.includes("Python"), names.join(","));
  assert.ok(first.tags.every((t) => t.code.startsWith("K:") && RECORD.some((s) => s.sid === t.sid)));
  assert.ok(store.dict.length >= 2);

  const second = await runKeywordPipeline({ mode: "student", title: "급식 잔반 줄이기", sentences: RECORD }, d);
  assert.equal(calls.length, 1, "두 번째 실행에서는 AI 를 부르지 않아야 한다");
  assert.equal(second.stats.ai_sent, 0);
  assert.deepEqual(second.keywords.map((k) => k.canonical).sort(), names.sort());
  assert.equal(second.stats.embedded, 0); // 표현 임베딩도 다시 만들지 않는다
});

test("파이프라인: AI 실패는 성공 결과로 확정하지 않고 기존 판정을 보존한다", async () => {
  const store = memoryStore();
  store.dict.push({ id: 1, canonical: "Python", category: "tech", vector: fakeVec("python") });
  const d = deps(store, async () => { throw new Error("timeout"); });
  await assert.rejects(runKeywordPipeline({ mode: "student", title: "잔반", sentences: RECORD }, d), /AI 검증 실패: timeout/);
  assert.deepEqual(store.dict.map((k) => k.canonical), ["Python"]);
  assert.ok([...store.aliases.values()].every((a) => a.decision === null));
});

test("안전한 불용어만 후보 제한 전에 버리고, 문맥 표현은 다시 판정한다", async () => {
  assert.equal(reusableStop("그래도", { surface: "그래도", decision: "stop", keyword_id: null, context_free: true }), true);
  assert.equal(reusableStop("사회", { surface: "사회", decision: "stop", keyword_id: null, context_free: true }), false);
  const store = memoryStore();
  store.aliases.set("사회", { surface: "사회", decision: "stop", keyword_id: null, context_free: true, vector: fakeVec("사회") });
  const calls: JudgeInput[] = [];
  const d = deps(store, fakeJudge({ 사회: { decision: "new", keyword: "사회 문제", category: "topic" } }, calls));
  const input = { mode: "student" as const, title: "지역 사회 탐구", sentences: [S("S1", "지역 사회 문제를 탐구했다.")] };
  const first = await runKeywordPipeline(input, d);
  assert.ok(first.keywords.some((k) => k.canonical === "사회 문제"));
  assert.equal(calls.length, 1);
  const second = await runKeywordPipeline(input, d);
  assert.ok(second.keywords.some((k) => k.canonical === "사회 문제"));
  assert.equal(calls.length, 1, "같은 근거·제목·판정 버전은 문맥 캐시를 재사용한다");
});

test("유사도만으로 관련 개념을 동의어로 합치지 않는다", () => {
  assert.equal(sameMeaningByForm("데이터분석", "데이터 분석"), true);
  assert.equal(sameMeaningByForm("파이썬", "Python"), true);
  assert.equal(sameMeaningByForm("인공지능", "머신러닝"), false);
  const dict: DictKeyword[] = [{ id: 1, canonical: "인공지능", category: "tech", vector: unit(1, 0) }];
  const verdict = screen([scored("머신러닝", unit(1, 0))], new Map(), dict);
  assert.equal(verdict[0].kind, "ambiguous");
});

test("기존 사전 키워드라도 계획 문장만 있으면 수행으로 자동 채택하지 않는다", async () => {
  const store = memoryStore();
  store.dict.push({ id: 1, canonical: "프로토타입", category: "output", vector: fakeVec("프로토타입") });
  store.aliases.set("프로토타입", { surface: "프로토타입", decision: "keyword", keyword_id: 1,
    context_free: true, vector: fakeVec("프로토타입") });
  const calls: JudgeInput[] = [];
  const d = deps(store, fakeJudge({}, calls));
  const input = { mode: "student" as const, title: "제품 구상", sentences: [S("S1", "프로토타입을 만들 계획이었다.")] };
  const first = await runKeywordPipeline(input, d);
  assert.ok(calls[0].items.some((i) => i.text === "프로토타입"));
  assert.ok(!first.keywords.some((k) => k.canonical === "프로토타입"));
  await runKeywordPipeline(input, d);
  assert.equal(calls.length, 1, "같은 계획 근거의 판정은 문맥 캐시로 재사용한다");
});

test("기록 제목의 희소한 표현은 본문에 있을 때만 검토 후보에 올린다", async () => {
  const store = memoryStore();
  const calls: JudgeInput[] = [];
  const filler = Array.from({ length: 80 }, (_, i) => `${String.fromCharCode(0xac00 + i)}나기술`).join(". ");
  const body = `${filler}. 프로토타입을 제작했다.`;
  const all = extractCandidates([S("S1", body)], 10_000);
  assert.ok(all.findIndex((c) => c.surface === "프로토타입") >= 60);
  const d = deps(store, fakeJudge({ 프로토타입: { decision: "new", keyword: "프로토타입", category: "output" } }, calls));
  await runKeywordPipeline({ mode: "student", title: "제품 탐구", recordTitles: [{ title: "프로토타입 제작", sids: ["S1"] }], sentences: [S("S1", body)] }, d);
  assert.ok(calls.some((c) => c.items.some((i) => i.text === "프로토타입")));
});

test("공통 학생 데이터는 현재 버전의 원문 근거와 출처만 제공하고 수행 여부를 추정하지 않는다", () => {
  const rows = buildStudentEvidence(
    [{ id: "r1", project_id: "p1", version_id: "v2" }],
    [{ record_version_id: "v1", source: "ai", tags: [{ code: "K:Python", sid: "S1" }] },
      { record_version_id: "v2", source: "ai", tags: [
        { code: "K:Python", sid: "S2", matched: "파이썬" },
        { code: "K:삭제", sid: "S2", removed: true },
      ] }],
    [{ id: 2, canonical: "Python", category: "tech" }],
  );
  assert.equal(rows.length, 1);
  assert.deepEqual({ id: rows[0].keywordId, source: rows[0].source, original: rows[0].original,
    execution: rows[0].execution }, { id: 2, source: "ai", original: "파이썬", execution: "unverified" });
});

test("갱신 지문은 신규·수정·삭제와 프로젝트 제목·주제 변경을 구별한다", () => {
  const project = { title: "환경 탐구", topic: "지역" };
  const a = { id: "r1", title: "설문", version_id: "v1", sentences: [{ hash: "a" }] };
  const key = (p: typeof project, rs: typeof a[]) => keywordFingerprint(p, rs, ["kw", "judge"]);
  const original = key(project, [a]);
  assert.equal(key(project, [a]), original);
  assert.notEqual(key({ ...project, title: "안전 탐구" }, [a]), original);
  assert.notEqual(key({ ...project, topic: "학교" }, [a]), original);
  assert.notEqual(key(project, [{ ...a, title: "면담" }]), original);
  assert.notEqual(key(project, [{ ...a, version_id: "v2" }]), original);
  assert.notEqual(key(project, [a, { id: "r2", title: "보고", version_id: "v1", sentences: [{ hash: "b" }] }]), original);
  assert.notEqual(key(project, []), original);
});

test("파이프라인: AI 가 만든 새 키워드가 기존 키워드와 같은 뜻이면 사전에 새로 넣지 않고 합친다", async () => {
  const store = memoryStore();
  store.dict.push({ id: 1, canonical: "설문조사", category: "activity", vector: fakeVec("설문조사") });
  const calls: JudgeInput[] = [];
  const d = deps(store, fakeJudge({ "학생 설문조사": { decision: "new", keyword: "설문 조사", category: "activity" } }, calls));
  const r = await runKeywordPipeline({ mode: "student", title: "설문", sentences: [S("S1", "학생 설문조사 결과를 정리해서 공유했다.")] }, d);
  assert.ok(r.keywords.some((k) => k.canonical === "설문조사" && k.keyword_id === 1), JSON.stringify(r.keywords.map((k) => k.canonical)));
  assert.ok(!store.dict.some((k) => k.canonical === "설문 조사"));
});

test("파이프라인: 학과·직무 원문은 모든 후보를 AI 가 보고 중요도를 매긴다", async () => {
  const store = memoryStore();
  store.dict.push({ id: 1, canonical: "데이터 분석", category: "activity", vector: fakeVec("데이터분석") });
  const calls: JudgeInput[] = [];
  const d = deps(store, fakeJudge({ "데이터 분석": { decision: "existing", keyword: "데이터 분석", importance: "high" } }, calls));
  const r = await runKeywordPipeline(
    { mode: "profile", title: "통계학과", sentences: [S("S1", "통계학과는 데이터 분석 방법을 배운다."), S("S2", "데이터 분석 실습을 한다.")] },
    d,
  );
  assert.equal(calls.length, 1);
  assert.ok(calls[0].items.some((i) => i.text === "데이터 분석")); // 사전에 있어도 중요도를 받으려고 보낸다
  assert.equal(r.keywords.find((k) => k.canonical === "데이터 분석")?.importance, "high");
});

// ───────── 추천·연결에 쓰기 ─────────

test("꼬리표 선택: 추천은 축만(A: 를 떼서), 연결은 키워드+축, 키워드가 없는 프로젝트는 규칙 태그", () => {
  const projects = [
    { id: "A", tags: new Map([["M17", ["s1"]], [keywordCode("Python"), ["s1"]], ["A:T01", ["s1"]], ["A:M17", ["s2"]]]) },
    { id: "B", tags: new Map([["M17", ["s3"]]]) },
  ];
  const rec = forRecommend(projects, "auto");
  assert.deepEqual([...rec[0].tags.keys()].sort(), ["M17", "T01"]);
  assert.deepEqual(rec[0].tags.get("M17"), ["s2"]); // 규칙 태그(s1)가 아니라 축(s2)의 근거
  assert.deepEqual([...rec[1].tags.keys()], ["M17"]);
  assert.deepEqual([...forGraph(projects, "auto")[0].tags.keys()].sort(), ["K:Python", "M17", "T01"]);
  assert.deepEqual([...forRecommend(projects, "rules")[0].tags.keys()], ["M17"]);
  assert.equal(forRecommend(projects, "keywords")[1].tags.size, 0);

  const recs = filterProjectRecords([{ tags: [{ code: "M17", sid: "s1", matched: "" }] }, { tags: [{ code: "K:Python", sid: "s2", matched: "" }, { code: "A:T01", sid: "s2", matched: "Python" }] }], "auto");
  assert.deepEqual(recs.map((r) => r.tags.map((t) => t.code)), [[], ["K:Python", "A:T01"]]);
});

test("공통 축: 정규식 패턴을 예시 말로 바꾸고, 축 코드는 아는 것만 최대 3개", () => {
  assert.equal(patternWords("설문 ?(조사|문항)"), "설문 조사 문항");
  assert.equal(patternWords("\\bsql\\b"), "sql");
  const axes = buildAxes({ version: "t", exclude_default: [], exclude_applies_to: [], tags: { M04: { label: "설문·표본 조사", group: "method", patterns: ["설문", "문항"] } } });
  assert.equal(axes[0].text, "설문·표본 조사: 설문, 문항");
  assert.ok(axes.some((a) => a.code === "D19")); // 보충 축
  assert.deepEqual(cleanAxes(["m04", "M04", "X99", "D19", "T01", "M01"], new Set(["M04", "D19", "T01", "M01"])), ["M04", "D19", "T01"]);
  assert.deepEqual(axisWeights([{ axes: ["M04", "D17"], importance: "medium" }, { axes: ["M04"], importance: "high" }]), { M04: 3, D17: 2 });
  assert.deepEqual(profileWeights({ "A:M04": 2, M04: 3, "K:설문": 3, D17: 1 }), { M04: 3, D17: 1 });
});

test("점수 분모 최소값: 칸이 하나뿐인 점수표가 쉽게 100점이 되지 않는다", () => {
  const projects = [{ id: "P", tags: new Map([["M06", ["s1"]]]) }];
  const one = { id: "one", weights: { M06: 2 } };
  assert.equal(scoreProfiles(projects, [one])[0].score, 100);
  assert.equal(scoreProfiles(projects, [one], { minTotal: MIN_TOTAL })[0].score, Math.round((100 * 2) / MIN_TOTAL * 10) / 10);
});

test("비슷한 키워드: 임베딩이 가까우면 점수표 칸을 채운 것으로 본다", () => {
  const vec: Record<string, Vec> = { "급식 데이터 분석": unit(1, 0.2), "데이터 분석": unit(1, 0.1), "웹 개발": unit(0, 1) };
  const out = expandRelated(
    [{ id: "P", tags: new Map([[keywordCode("급식 데이터 분석"), ["s1"]]]) }],
    [keywordCode("데이터 분석"), keywordCode("웹 개발")],
    (c) => vec[c],
  );
  assert.deepEqual(out[0].tags.get("K:데이터 분석"), ["s1"]);
  assert.ok(!out[0].tags.has("K:웹 개발"));
  assert.ok(cosine(vec["급식 데이터 분석"], vec["데이터 분석"]) > 0.8);
});

test("AI 프롬프트: 후보 ID, 가까운 기존 키워드, 문장이 들어간다", () => {
  const p = judgePrompt({ mode: "student", title: "잔반", topic: "환경", items: [{ id: "c1", text: "잔반 데이터", sentences: ["잔반 데이터를 모았다."], nearest: [{ keyword: "데이터 분석", similarity: 0.71 }], axes: [{ code: "M06", label: "정량 분석" }] }] });
  assert.ok(p.includes("[c1] 잔반 데이터"));
  assert.ok(p.includes("데이터 분석(0.71)"));
  assert.ok(p.includes("잔반 데이터를 모았다."));
  assert.ok(p.includes("축 후보: M06 정량 분석"));
});

test("파이프라인: AI 가 고른 축이 키워드에 저장되고, 다음 실행에서는 AI 없이 같은 축을 받는다", async () => {
  const store = memoryStore();
  const calls: JudgeInput[] = [];
  const axisList = [
    { code: "M04", label: "설문·표본 조사", vector: fakeVec("설문 문항 조사") },
    { code: "D17", label: "식품·농업·먹거리", vector: fakeVec("급식 잔반 음식") },
  ];
  const d: Deps = {
    ...deps(store, fakeJudge({
      "잔반": { decision: "new", keyword: "급식 잔반", category: "topic", importance: "high", axes: ["D17", "Z99"] },
      "설문조사": { decision: "new", keyword: "설문 조사", category: "activity", axes: ["M04"] },
    }, calls)),
    axes: async () => axisList,
  };
  const first = await runKeywordPipeline({ mode: "student", title: "잔반", sentences: RECORD }, d);
  const jan = first.keywords.find((k) => k.canonical === "급식 잔반")!;
  assert.deepEqual(jan.axes, ["D17"]); // 모르는 축 Z99 는 버림
  assert.ok(first.tags.some((t) => t.code === "A:D17" && t.matched === "급식 잔반"));
  assert.ok(calls[0].items.every((i) => Array.isArray(i.axes)));
  assert.deepEqual(store.dict.find((k) => k.canonical === "급식 잔반")?.axes, ["D17"]);

  const second = await runKeywordPipeline({ mode: "student", title: "잔반", sentences: RECORD }, d);
  assert.equal(calls.length, 1);
  assert.deepEqual(second.keywords.find((k) => k.canonical === "급식 잔반")?.axes, ["D17"]);
});

test("거름망: 사전 대표 이름과 띄어쓰기만 다르면 AI 없이 같은 키워드", () => {
  const dict: DictKeyword[] = [{ id: 1, canonical: "모바일 애플리케이션", category: "output", vector: unit(1, 0) }];
  const v = screen([scored("모바일애플리케이션", unit(0, 1))], new Map(), dict);
  assert.equal(v[0].kind, "known");
  assert.equal(v[0].kind === "known" && v[0].how, "exact");
});

test("축 후보: 사전 예시 힌트를 앞에 두고 임베딩 상위로 채운다", async () => {
  const { axisCandidates } = await import("../../lib/core/index.ts");
  const axes = [
    { code: "D03", label: "환경", vector: unit(0, 1) },
    { code: "D09", label: "청소년 서비스", vector: unit(1, 0) },
    { code: "M03", label: "사용자 조사", vector: unit(0.9, 0.1) },
  ];
  assert.deepEqual(axisCandidates(unit(1, 0), axes, ["D03", "X99"], 2), ["D03", "D09", "M03"]);
});

test("축 변별력·교과 묶음·건강 축 분리", async () => {
  const { axisIdf, isSubjectProject, buildAxes } = await import("../../lib/core/index.ts");
  const idf = axisIdf([{ weights: { M17: 3, D18: 2 } }, { weights: { M17: 3 } }, { weights: { M17: 2, D03: 1 } }]);
  assert.ok(idf("D18") > idf("M17")); // 드문 축이 더 무겁다
  assert.ok(isSubjectProject("국어") && isSubjectProject("주제중심") && isSubjectProject("수학 수업"));
  assert.ok(!isSubjectProject("비건 식생활 이해 문제탐색 프로젝트"));
  const axes = buildAxes({ version: "t", exclude_default: [], exclude_applies_to: [], tags: { D05: { label: "건강·안전", group: "topic", patterns: ["건강", "안전"] } } });
  assert.equal(axes.find((a) => a.code === "D05")!.label, "안전·위험");
  assert.ok(axes.some((a) => a.code === "D22" && a.label === "건강·의료"));
});

test("프로젝트 대표 글: 길면 처음부터 끝까지 고르게 골라 한도 안에 담는다", async () => {
  const { docText } = await import("../../lib/server/keywords/pipeline.ts");
  const sentences = Array.from({ length: 400 }, (_, i) => ({ text: `${i}번째 문장입니다 내용내용내용내용` }));
  const t = docText("제목", "주제", sentences, 2000);
  assert.ok(t.length <= 2000);
  const idx = t.split("\n").slice(2).map((l) => Number(l.split("번째")[0]));
  assert.equal(idx[0], 0); // 앞
  assert.ok(idx.some((i) => i > 180 && i < 220)); // 중간
  assert.ok(idx.at(-1)! >= 350); // 끝
  assert.equal(docText("제목", null, [{ text: "짧다" }]), "제목\n짧다");
});

test("관심: 내 관심을 덮는 정도와 학과 주제를 채운 정도를 함께 (칸 하나짜리 학과가 100점이 되지 않게)", async () => {
  const { interestScores, rarityAmongStudents } = await import("../../lib/core/index.ts");
  const mine = new Map([["D17", 2], ["D07", 1], ["D18", 1]]);
  const r = interestScores(mine, [
    { id: "nurse", weights: { D18: 3 } },              // 내 관심 중 일부만
    { id: "food", weights: { D17: 3, D22: 2 } },       // 가장 많이 다룬 주제
    { id: "none", weights: { D10: 3 } },
  ]);
  assert.deepEqual(r.map((x) => x.profile_id), ["food", "nurse"]);
  assert.ok(r.find((x) => x.profile_id === "nurse")!.score < 100);
  const rare = rarityAmongStudents({ M22: 0.9, O06: 0.1 });
  assert.ok(rare("M22") < rare("O06") && rare("X") === 1);
});

test("축 바로잡기: 체육은 스포츠·여가, 메이크업은 문화·예술, 건강 말이 있으면 그대로", async () => {
  const { guardAxes } = await import("../../lib/core/index.ts");
  assert.deepEqual(guardAxes("체육 대회", ["D22", "D18"]), ["D18"]);
  assert.deepEqual(guardAxes("메이크업", ["D22"]), ["D07"]);
  assert.deepEqual(guardAxes("운동 건강", ["D22"]), ["D22"]);
  assert.deepEqual(guardAxes("약학 탐구일지", ["D22"]), ["D22"]);
});

test("추천 관점 4가지: 관심은 개인주제 기준, 많이 해 온 것은 흔한 활동을 덜 센다", async () => {
  const { lensScores } = await import("../../lib/core/index.ts");
  const tags = (...c: string[]) => new Map(c.map((x) => [x, ["s1"]]));
  const projects = [
    { id: "team", tags: tags("M23", "M22", "D10") },
    { id: "own", tags: tags("M23", "O06", "D17") },
    { id: "own2", tags: tags("O06", "D17") },
  ];
  const profiles = [
    { id: "food", weights: { D17: 3, O06: 1 } },
    { id: "pitch", weights: { M23: 3, M22: 3 } },
    { id: "edit", weights: { O06: 3, M23: 1 } },
    { id: "city", weights: { D10: 3 } },
  ] as { id: string; weights: Record<string, number> }[];
  const r = lensScores(projects, profiles, { selfChosen: new Set(["own", "own2"]) });
  assert.equal(r.interest[0].profile_id, "food");
  assert.ok(!r.interest.some((x: { profile_id: string }) => x.profile_id === "city"));
  assert.equal(r.repeated[0].profile_id, "edit");
  assert.equal(r.overall.length > 0 && r.deep.length > 0, true);
});

test("종합: 주제가 하나도 안 겹치면 낮춘다 (수학·이론 칸은 판단에서 뺀다)", async () => {
  const { topicFit, scoreProfiles } = await import("../../lib/core/index.ts");
  const tags = (...c: string[]) => new Map(c.map((x) => [x, ["s1"]]));
  const projects = [{ id: "p", tags: tags("M22", "M06", "D17") }];
  const r = topicFit(scoreProfiles(projects, [
    { id: "nurse", weights: { M22: 3, D22: 3 } },   // 활동만 겹침 → 감점
    { id: "stats", weights: { M06: 3, D21: 3 } },   // 주제 칸이 수학·이론뿐 → 감점 없음
    { id: "food", weights: { D17: 3, M22: 1 } },
  ]));
  const nurse = r.find((x) => x.profile_id === "nurse")!;
  assert.equal((nurse as { offTopic?: boolean }).offTopic, true);
  assert.ok(!(r.find((x) => x.profile_id === "stats") as { offTopic?: boolean }).offTopic);
});

test("축 바로잡기: 의약품 안전은 건강·의료, 야간 귀가 안전은 그대로", async () => {
  const { guardAxes } = await import("../../lib/core/index.ts");
  assert.deepEqual(guardAxes("의약품 안전", ["D05"]), ["D22"]);
  assert.deepEqual(guardAxes("야간 귀가 안전", ["D05", "D02"]), ["D05", "D02"]);
});

test("축 바로잡기: 그냥 '프로토타입 제작'은 실물 시제품, 앱 프로토타입은 소프트웨어, 수업 이름 '체육'은 축 없음", async () => {
  const { guardAxes } = await import("../../lib/core/index.ts");
  assert.deepEqual(guardAxes("프로토타입 제작", ["O06", "M17"]), ["O09"]);
  assert.deepEqual(guardAxes("앱 프로토타입", ["O06", "M17"]), ["O06", "M17"]);
  assert.deepEqual(guardAxes("체육", ["D18", "D22"]), []);
  assert.deepEqual(guardAxes("농구", ["D18"]), ["D18"]);
});

test("저장된 축 태그에도 바로잡기 규칙을 읽을 때 적용한다", async () => {
  const { regardTags } = await import("../../lib/core/index.ts");
  const out = regardTags([
    { code: "A:O06", sid: "s1", matched: "프로토타입 제작" },
    { code: "A:D18", sid: "s2", matched: "체육" },
    { code: "K:체육", sid: "s2", matched: "체육" },
  ]);
  assert.deepEqual(out.map((t: { code: string }) => t.code), ["A:O09", "K:체육"]);
});

test("후보: 숫자 + 세는 말에 붙여 쓴 말을 떼어 낸다 (제2형염증성질환 → 염증성질환)", async () => {
  const { extractCandidates } = await import("../../lib/core/index.ts");
  const c = extractCandidates([{ sid: "a", text: "내가 전하고 싶은 제2형염증성질환을 사람들에게 알리고 싶었다" }]).map((x: { surface: string }) => x.surface);
  assert.ok(c.includes("염증성질환"), c.join(","));
  assert.ok(!c.includes("형염증성질환"));
});

test("후보 고르기: 제목에 있는 말은 관련도가 낮아도 먼저 고른다", async () => {
  const { pickCandidates } = await import("../../lib/core/index.ts");
  const v = (x: number, y: number) => [x, y];
  const cands = [{ surface: "영상", display: "영상", sids: ["a"], count: 9 }, { surface: "염증성질환", display: "염증성질환", sids: ["b"], count: 1 }];
  const vectors = new Map([["영상", v(1, 0)], ["염증성질환", v(0.05, 1)]]);
  const r = pickCandidates(cands, vectors, v(1, 0), 1, { minRelevance: 0.2, mmrLambda: 0.7 }, new Set(["염증성질환"]));
  assert.deepEqual(r.map((x: { surface: string }) => x.surface), ["염증성질환"]);
});

test("기록 0건 정리와 A→B→A 재처리, 그래프 참조 변경을 감지한다", async () => {
  const { needsKeywordRefresh, sameRecordVersionRefs, keywordFingerprint } = await import("../../lib/core/index.ts");
  const project = { title: "A", topic: null };
  const record = { id: "r1", title: "메모", version_id: "v1", sentences: [{ hash: "h1" }] };
  const a = keywordFingerprint(project, [record], ["kw", "judge", "model", "embed", "512", "dict-v1"]);
  const b = keywordFingerprint({ ...project, title: "B" }, [record], ["kw", "judge", "model", "embed", "512", "dict-v1"]);
  const empty = keywordFingerprint(project, [], ["kw", "judge", "model", "embed", "512", "dict-v1"]);
  assert.ok(needsKeywordRefresh(0, empty, a));
  assert.ok(!needsKeywordRefresh(0, empty));
  assert.ok(needsKeywordRefresh(1, a, b));
  assert.ok(!needsKeywordRefresh(1, a, a));
  assert.ok(sameRecordVersionRefs(["v2", "v1"], ["v1", "v2"]));
  assert.ok(!sameRecordVersionRefs(["v1"], []));
  const baseline = ["kw", "judge", "model", "embed", "512", "dict-v1"];
  for (const i of [1, 2, 3, 4, 5]) {
    const changed = [...baseline]; changed[i] += "-new";
    assert.notEqual(a, keywordFingerprint(project, [record], changed));
  }
});

test("기록을 모두 지운 프로젝트는 빈 결과를 만들며 임베딩·판정 API를 부르지 않는다", async () => {
  const result = await runKeywordPipeline({ mode: "student", title: "빈 프로젝트", sentences: [] }, {
    store: memoryStore(),
    embed: async () => { throw new Error("empty project must not embed"); },
    judge: async () => { throw new Error("empty project must not judge"); },
  });
  assert.deepEqual(result.tags, []);
  assert.equal(result.stats.embedded, 0);
  assert.equal(result.usage, null);
});

test("문맥 판정 캐시가 없으면 예전 불용어 판정을 그대로 쓰고 AI 에 다시 묻지 않는다 (D057)", async () => {
  const store = Object.assign(memoryStore(), { contextCache: false });
  store.aliases.set("사회", { surface: "사회", decision: "stop", keyword_id: null, context_free: true, vector: fakeVec("사회") });
  const calls: JudgeInput[] = [];
  const d = deps(store, fakeJudge({ 사회: { decision: "new", keyword: "사회 문제", category: "topic" } }, calls));
  const input = { mode: "student" as const, title: "탐구", sentences: [S("S1", "사회 시간에 탐구했다.")] };
  await runKeywordPipeline(input, d);
  await runKeywordPipeline(input, d);
  assert.ok(!calls.some((c) => c.items.some((i) => i.text === "사회")), "캐시 없이 같은 말을 실행마다 다시 묻지 않는다");
});

test("스냅샷의 기록 순서는 DB(uuid 바이트 순)와 같은 코드 단위 순서 (D059)", async () => {
  const { projectSnapshot } = await import("../../lib/core/keywords/refresh-key.ts");
  const ids = ["b0000000-0000-4000-8000-000000000000", "0a000000-0000-4000-8000-000000000000", "a9000000-0000-4000-8000-000000000000"];
  const snap = projectSnapshot({ title: "t", topic: null }, ids.map((id) => ({ id, title: id, version_id: null, sentences: [] })));
  assert.deepEqual(snap.records.map((r) => r.id), [...ids].sort());
});

test("학생 기록 후보: 긴 문서 하나에 몰린 말보다 여러 기록에 나온 말이 앞선다 (D060)", async () => {
  const { extractCandidates } = await import("../../lib/core/keywords/index.ts");
  const long = Array.from({ length: 40 }, (_, i) => ({ sid: `N1·V1·S${i + 1}`, text: `사업계획서 내용을 정리했다 ${i}` }));
  const notes = Array.from({ length: 5 }, (_, i) => ({ sid: `N${i + 2}·V1·S1`, text: "인터뷰 질문을 다듬었다" }));
  const byCount = extractCandidates([...long, ...notes], 10_000);
  const byRecord = extractCandidates([...long, ...notes], 10_000, { byRecord: true });
  assert.ok(byCount.findIndex((c) => c.surface === "사업계획서") < byCount.findIndex((c) => c.surface === "인터뷰"), "예전: 많이 나온 순");
  assert.ok(byRecord.findIndex((c) => c.surface === "인터뷰") < byRecord.findIndex((c) => c.surface === "사업계획서"), "D060: 기록 수 순");
  assert.equal(byRecord.find((c) => c.surface === "사업계획서")?.capped, 3, "한 기록에서는 3번까지만 센다");
});

test("대표 글 순서: 기록마다 돌아가며 한 문장씩 (D060)", async () => {
  const { roundRobinByRecord } = await import("../../lib/server/keywords/pipeline.ts");
  const s = [{ sid: "N1·V1·S1" }, { sid: "N1·V1·S2" }, { sid: "N1·V1·S3" }, { sid: "N2·V1·S1" }, { sid: "N3·V1·S1" }];
  assert.deepEqual(roundRobinByRecord(s).map((x) => x.sid), ["N1·V1·S1", "N2·V1·S1", "N3·V1·S1", "N1·V1·S2", "N1·V1·S3"]);
});

test("추천·연결: AI 꼬리표가 없는 기록의 규칙 태그는 살리고, 있는 기록에서는 섞지 않는다 (D060)", async () => {
  const { forRecommend, forGraph } = await import("../../lib/core/keywords/index.ts");
  const tags = new Map<string, string[]>([
    ["A:M04", ["N1·V1·S1"]], ["K:설문", ["N1·V1·S1"]],
    ["M04", ["N1·V1·S2"]], // AI 가 다룬 기록 1 → 버림
    ["D02", ["N2·V1·S1"]], // AI 꼬리표가 없는 기록 2 → 살림
  ]);
  const rec = forRecommend([{ id: "p", tags }], "auto")[0].tags;
  assert.deepEqual([...rec.keys()].sort(), ["D02", "M04"]);
  assert.deepEqual(rec.get("M04"), ["N1·V1·S1"], "기록 1 의 규칙 태그 M04 근거는 섞이지 않는다");
  const graph = forGraph([{ id: "p", tags }], "auto")[0].tags;
  assert.ok(graph.has("D02") && graph.has("K:설문"));
  assert.deepEqual([...forRecommend([{ id: "p", tags }], "keywords")[0].tags.keys()], ["M04"], "keywords 모드는 그대로 AI 꼬리표만");
});

test("공용 사전 조회: 한글 후보를 URL 한도 안으로 나눈다 (D060, 후보가 많은 프로젝트에서 fetch failed)", async () => {
  const { chunkByUrlLength } = await import("../../lib/core/url-chunk.ts");
  const words = Array.from({ length: 1000 }, (_, i) => `휠체어 이용자 영화관 접근성 문제 ${i}`);
  const parts = chunkByUrlLength(words);
  assert.equal(parts.flat().length, 1000);
  for (const p of parts) assert.ok(p.map((w) => encodeURIComponent(w).length + 3).reduce((a, b) => a + b, 0) <= 6000);
});
