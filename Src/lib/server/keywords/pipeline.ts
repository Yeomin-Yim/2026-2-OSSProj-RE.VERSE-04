// 키워드 파이프라인 전체 흐름. DB·OpenAI 는 밖에서 넣어 준다(deps) → 테스트와 터미널 스크립트에서도 그대로 쓴다.
//   ① 정리      : 짧은 문장·같은 문장 빼기
//   ② 후보 추출 : 명사·명사구 넉넉하게 (규칙) → 임베딩 관련도 + MMR 로 고르기
//   ③ 거름망    : 처리 이력 · 불용어 · 사전 임베딩 유사도로 AI 없이 처리
//   ④ AI 검증   : 신규·모호한 후보만 한 번에 묶어서
//   ⑤ 확정·갱신 : 새 키워드는 임베딩으로 중복을 한 번 더 확인하고 사전·처리 이력에 저장
// "@/..." 경로를 쓰지 않는다 (node 스크립트에서 바로 불러 쓰기 위해).

import {
  cosine,
  CONTEXT_SENSITIVE,
  byRecordRank,
  extractCandidates,
  recordOfSid,
  keywordCode,
  nearestKeywords,
  PARAMS,
  pickCandidates,
  resolve,
  reusableStop,
  sameMeaningByForm,
  screen,
  toKeywordTags,
  proposeAxes,
  axisCandidates,
  type AiJudgment,
  type AxisVec,
  type AliasMemo,
  type AskItem,
  type DictKeyword,
  type FinalKeyword,
  type KeywordCategory,
  type LearnAlias,
  type Resolved,
  type Vec,
  type Verdict,
} from "../../core/keywords/index.ts";
import type { Sentence, Tag } from "../../core/types.ts";
import { createHash } from "node:crypto";
import { JUDGE_VERSION } from "./judge.ts";

export type Mode = "student" | "profile";

export interface CachedAlias extends AliasMemo {
  vector: Vec | null;
}

export interface KeywordStore {
  loadDictionary(): Promise<DictKeyword[]>;
  /** 후보 제한 전 가벼운 판정 조회. 벡터를 전부 읽지 않는다. */
  loadAliasDecisions(surfaces: string[]): Promise<Map<string, AliasMemo>>;
  loadContextDecisions(keys: string[]): Promise<Map<string, AliasMemo>>;
  /** 문맥 판정 캐시가 있는가. 없으면 문맥 재판정(같은 말을 문맥마다 다시 묻기)을 끈다: 실행마다 같은 질문이 반복돼 비용만 늘기 때문 (D057) */
  contextCache?: boolean;
  /** 표현 → 처리 이력 (+ 저장해 둔 임베딩). 없는 표현은 빠진다 */
  loadAliases(surfaces: string[]): Promise<Map<string, CachedAlias>>;
  /** 처음 본 표현의 임베딩을 저장한다 (판정 없이). 다음에는 임베딩을 다시 만들지 않는다 */
  saveEmbeddings(items: { surface: string; vector: Vec }[]): Promise<void>;
  /** 새 키워드와 처리 이력을 저장하고, 대표 이름 → 키워드 id 를 돌려준다 */
  learn(
    created: { canonical: string; category: KeywordCategory; vector: Vec; origin: Mode; axes: string[] }[],
    aliases: LearnAlias[],
    /** 사전에 있지만 축이 비어 있던 키워드에 채울 축 */
    axesFor?: { canonical: string; axes: string[] }[],
    contexts?: { key: string; surface: string; decision: "keyword" | "stop"; canonical: string | null }[],
  ): Promise<Map<string, number>>;
}

export interface JudgeInput {
  mode: Mode;
  title: string;
  topic: string;
  items: { id: string; text: string; sentences: string[]; nearest: { keyword: string; similarity: number }[]; axes: { code: string; label: string; hint?: boolean }[] }[];
  /** 공통 축 목록 (코드 · 이름 · 예시). 프롬프트 앞에 한 번 보여 준다 */
  legend?: { code: string; text: string }[];
}

export interface Usage { input_tokens: number; output_tokens: number; model: string; ms: number }

export interface Deps {
  store: KeywordStore;
  /** 여러 글을 한 번에 임베딩 */
  embed(texts: string[]): Promise<{ vectors: Vec[]; tokens: number }>;
  /** 모호한 후보를 AI 가 판정 */
  judge(input: JudgeInput): Promise<{ judgments: AiJudgment[]; usage: Usage }>;
  /** 공통 축과 그 임베딩 (2층). 없으면 축 없이 1층 키워드만 만든다 */
  axes?: () => Promise<AxisVec[]>;
  /** 키워드 표현에 규칙 사전의 예시 말이 들어 있는 축 코드 (AI 에 주는 힌트. 확정이 아님) */
  axisHints?: (text: string) => string[];
  modelId?: string;
  /** 평가 실험용: 공용 사전의 '어디서든 버림' 판정을 쓰지 않는다 (운영에서는 쓰지 않음) */
  ignoreGlobalStops?: boolean;
}

export interface PipelineInput {
  mode: Mode;
  title: string;
  topic?: string | null;
  recordTitles?: { title: string; sids: string[] }[];
  sentences: Pick<Sentence, "sid" | "text" | "hash">[];
}

export interface PipelineResult {
  keywords: (FinalKeyword & { code: string })[];
  tags: Tag[];
  stats: Resolved["stats"] & { embedded: number; embed_tokens: number; deferred: number; merged_new: number;
    candidate_pool: number; screened_out: number; record_anchors: number };
  problems: string[];
  usage: Usage | null;
}

/** 프로젝트 전체를 대표하는 글의 길이. 한국어는 글자당 토큰이 1개를 넘어서, 임베딩 한도(8,192토큰)를 넉넉히 밑돌게 잡는다 */
const DOC_CHARS = 4000;

/** 긴 프로젝트는 앞부분만이 아니라 처음부터 끝까지 고르게 문장을 골라 DOC_CHARS 안에 담는다 */
export function docText(title: string, topic: string | null | undefined, sentences: { text: string }[], max = DOC_CHARS): string {
  const headText = [title, topic ?? ""].filter(Boolean).join("\n");
  const all = sentences.map((s) => s.text);
  const total = all.reduce((n, t) => n + t.length + 1, 0);
  if (headText.length + total <= max) return [headText, ...all].join("\n");
  const step = total / (max - headText.length);
  const picked: string[] = [];
  let budget = max - headText.length;
  for (let i = 0; i < all.length && budget > 0; i += Math.max(1, Math.round(step))) {
    if (all[i].length + 1 > budget) continue;
    picked.push(all[i]);
    budget -= all[i].length + 1;
  }
  return [headText, ...picked].join("\n");
}
/** 사전 키워드에 축이 없을 때 임베딩만으로 붙이는 최소 유사도 (저장하지 않고 그때그때 계산) */
export const AXIS_FALLBACK = 0.45;
const MIN_SENTENCE = 4;

/** 기록마다 돌아가며 한 문장씩 늘어놓는다: 대표 글을 앞에서 자를 때 긴 기록 하나만 남지 않게 (D060) */
export function roundRobinByRecord<T extends { sid: string }>(sentences: T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const s of sentences) {
    const k = recordOfSid(s.sid);
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  const lists = [...groups.values()];
  const out: T[] = [];
  for (let i = 0; out.length < sentences.length; i++) for (const l of lists) if (l[i]) out.push(l[i]);
  return out;
}

/** ① 정리: 너무 짧은 문장, 같은 문장(해시)을 뺀다 */
export function cleanSentences<T extends Pick<Sentence, "text" | "hash">>(sentences: T[]): T[] {
  const seen = new Set<string>();
  return sentences.filter((s) => {
    if (s.text.trim().length < MIN_SENTENCE || seen.has(s.hash)) return false;
    seen.add(s.hash);
    return true;
  });
}

export async function runKeywordPipeline(input: PipelineInput, deps: Deps): Promise<PipelineResult> {
  const problems: string[] = [];
  const sentences = cleanSentences(input.sentences);
  const empty = { candidates: 0, self_known: 0, self_dropped: 0, ai_sent: 0, ai_existing: 0, ai_new: 0, ai_dropped: 0, ai_missing: 0, embedded: 0, embed_tokens: 0, deferred: 0, merged_new: 0, candidate_pool: 0, screened_out: 0, record_anchors: 0 };
  if (!sentences.length) return { keywords: [], tags: [], stats: empty, problems, usage: null };

  // ② 후보 추출 + 임베딩 (이미 본 표현은 저장해 둔 임베딩을 쓴다)
  // 제목의 말이 본문에 한 번이라도 나오면 후보로 꼭 남긴다 (학생이 직접 붙인 주제. 판단기록 D19: "제2형 염증성질환 영상" 이 본문에 한 번만 나와 빠졌다)
  // 학생 기록은 '여러 기록에 나온 말' 순: 긴 문서 하나가 후보를 독차지하지 않게 (D060)
  const all = extractCandidates(sentences, 10_000, { byRecord: input.mode === "student" });
  // 문맥 재판정은 캐시가 있을 때만. 없으면 문맥 민감 단어도 예전 판정을 그대로 쓴다 (D057)
  const contextAware = input.mode === "student" && !!deps.store.contextCache;
  // ignoreGlobalStops: 평가 실험용 — 공용 사전의 '어디서든 버림' 판정을 전혀 쓰지 않는다 (D060 에서 평가로 미룬 비교군)
  const SENS: ReadonlySet<string> = deps.ignoreGlobalStops ? ({ has: () => true } as unknown as ReadonlySet<string>) : contextAware ? CONTEXT_SENSITIVE : new Set<string>();
  const sentenceText = new Map(sentences.map((s) => [s.sid, s.text]));
  const decisions = input.mode === "student" ? await deps.store.loadAliasDecisions(all.map((c) => c.surface)) : new Map<string, AliasMemo>();
  const broad = new Set(["프로젝트", "팀원", "수업"]);
  const eligible = input.mode === "student" ? all.filter((c) => !reusableStop(c.surface, decisions.get(c.surface), SENS))
    .sort((a, b) => Number(broad.has(a.surface)) - Number(broad.has(b.surface)) || byRecordRank(a, b)) : all;
  const top = eligible.slice(0, 60);
  const titleWords = new Set(extractCandidates([{ sid: "title", text: input.title }]).map((c) => c.surface));
  const fromTitle = input.mode === "student" ? eligible.filter((c) => titleWords.has(c.surface)) : [];
  const titleEvidence = (input.recordTitles ?? []).map((record, i) => ({
    words: new Set(extractCandidates([{ sid: `record-title-${i}`, text: record.title }]).map((c) => c.surface)),
    sids: new Set(record.sids),
  }));
  const anchorPriority = (cand: { surface: string; sids: string[] }) =>
    Number(cand.sids.some((sid) => /했다|하였다|하고|실시|수행|제작|만들었다/.test(sentenceText.get(sid) ?? "")
      && !/예정|계획|못했|실패|아직/.test(sentenceText.get(sid) ?? ""))) * 3
    + Number(decisions.get(cand.surface)?.decision === "keyword") * 4
    + Number(cand.surface.includes(" ")) * 2 + Math.min(cand.surface.length, 20) / 100;
  const recordAnchors = input.mode === "student" ? eligible.filter((c) =>
    titleEvidence.some((r) => r.words.has(c.surface) && c.sids.some((sid) => r.sids.has(sid)))
    && !broad.has(c.surface) && !top.some((t) => t.surface === c.surface) && !fromTitle.some((t) => t.surface === c.surface))
    .sort((a, b) => anchorPriority(b) - anchorPriority(a) || b.count - a.count).slice(0, 3) : [];
  const cands = [...top, ...fromTitle.filter((c) => !top.some((t) => t.surface === c.surface)), ...recordAnchors];
  const must = new Set(fromTitle.map((c) => c.surface));
  for (const c of recordAnchors) must.add(c.surface); // 검토 기회만 보장. 최종 채택은 문장 근거로 판정한다.
  const aliases = await deps.store.loadAliases(cands.map((c) => c.surface));
  const vectors = new Map<string, Vec>();
  for (const [s, a] of aliases) if (a.vector) vectors.set(s, a.vector);
  const missing = cands.filter((c) => !vectors.has(c.surface)).map((c) => c.surface);

  // 대표 글: 학생 기록은 기록마다 돌아가며 한 문장씩 (D060)
  const doc0 = docText(input.title, input.topic, input.mode === "student" ? roundRobinByRecord(sentences) : sentences);
  const { vectors: embedded, tokens } = await deps.embed([doc0, ...missing]);
  const doc = embedded[0];
  missing.forEach((s, i) => vectors.set(s, embedded[i + 1]));
  if (missing.length) await deps.store.saveEmbeddings(missing.map((s, i) => ({ surface: s, vector: embedded[i + 1] })));

  const picked = pickCandidates(cands, vectors, doc,
    input.mode === "profile" ? PARAMS.keepProfile : PARAMS.keepStudent + PARAMS.reserveStudent, PARAMS, must);

  // ③ 거름망
  const dict = await deps.store.loadDictionary();
  let verdicts: Verdict[] = screen(picked, aliases, dict, PARAMS, SENS);
  const evidenceTexts = (cand: { sids: string[] }) => [...new Set(cand.sids.map((sid) => sentenceText.get(sid) ?? "").filter(Boolean))];
  const uncertainEvidence = (cand: { sids: string[] }) => evidenceTexts(cand).some((text) =>
    /예정|계획|하려고|하고 싶|해보고 싶|못했|실패|하려 했|빌리지 못|아직|다른 사람/.test(text));
  const keyFor = (cand: { surface: string; sids: string[] }) => createHash("sha256").update(JSON.stringify([
    JUDGE_VERSION, deps.modelId ?? "", cand.surface, input.title, input.topic ?? "",
    evidenceTexts(cand),
  ])).digest("hex");
  const contextKeys = contextAware ? picked.filter((c) => SENS.has(c.surface)
    || decisions.get(c.surface)?.context_free === false || uncertainEvidence(c)
    || recordAnchors.some((anchor) => anchor.surface === c.surface)).map(keyFor) : [];
  const contextCache = contextKeys.length ? await deps.store.loadContextDecisions(contextKeys) : new Map<string, AliasMemo>();
  const byId = new Map(dict.map((k) => [k.id, k]));
  verdicts = verdicts.map((v) => {
    const memo = contextCache.get(keyFor(v.cand));
    if (memo?.decision === "stop") return { kind: "drop", cand: v.cand, how: "alias" };
    if (memo?.decision === "keyword" && memo.keyword_id && byId.has(memo.keyword_id))
      return { kind: "known", cand: v.cand, keyword: byId.get(memo.keyword_id)!, how: "alias" };
    return v;
  });
  if (input.mode === "student") verdicts = verdicts.map((v) =>
    // 기록 제목 후보(최대 3)는 늘 AI 가 근거를 본다. 나머지 재판정은 문맥 캐시가 있을 때만 (D057)
    (recordAnchors.some((c) => c.surface === v.cand.surface)
      || (contextAware && decisions.get(v.cand.surface)?.context_free === false)
      || (SENS.has(v.cand.surface) && decisions.get(v.cand.surface)?.decision === "stop")
      || (contextAware && v.kind === "known" && v.keyword.category !== "topic" && uncertainEvidence(v.cand)))
    && v.kind === "known" && !contextCache.has(keyFor(v.cand))
    ? { kind: "ambiguous", cand: v.cand, nearest: withKeyword(nearestKeywords(v.cand.vector, dict, PARAMS.nearestK, PARAMS.nearestMin), v.keyword, v.cand.vector) }
    : v);
  if (input.mode === "profile") {
    // 학과·직무 원문은 키워드마다 중요도(1~3)가 필요하므로, 불용어가 아닌 후보는 모두 AI 가 본다 (한 번만 돌리는 작업)
    verdicts = verdicts.map((v) =>
      v.kind === "known"
        ? { kind: "ambiguous", cand: v.cand, nearest: withKeyword(nearestKeywords(v.cand.vector, dict, PARAMS.nearestK, PARAMS.nearestMin), v.keyword, v.cand.vector) }
        : v,
    );
  }
  const screenedOut = verdicts.filter((v) => v.kind === "drop").length;
  if (input.mode === "student") verdicts = verdicts.filter((v) => v.kind !== "drop").slice(0, PARAMS.keepStudent);

  // ④ AI 검증: 모호한 것만, 관련도 높은 순으로 최대 maxAmbiguous 개. 축 후보(임베딩 상위 5개)도 함께 보여 준다
  const axisVecs = deps.axes ? await deps.axes() : [];
  const axisLabel = new Map(axisVecs.map((a) => [a.code, a.label]));
  const ambiguous = verdicts.filter((v): v is Extract<Verdict, { kind: "ambiguous" }> => v.kind === "ambiguous");
  ambiguous.sort((a, b) => b.cand.relevance - a.cand.relevance);
  const hintsOf = (s: string) => (deps.axisHints ? deps.axisHints(s) : []);
  const hintMap = new Map<string, string[]>();
  const asked: AskItem[] = ambiguous.slice(0, PARAMS.maxAmbiguous).map((verdict, i) => {
    const hints = hintsOf(verdict.cand.display);
    hintMap.set(`c${i + 1}`, hints);
    return { id: `c${i + 1}`, verdict, axes: axisVecs.length ? axisCandidates(verdict.cand.vector, axisVecs, hints) : [] };
  });
  const deferred = ambiguous.length - asked.length;
  const askedSet = new Set(asked.map((a) => a.verdict));
  verdicts = verdicts.filter((v) => v.kind !== "ambiguous" || askedSet.has(v));

  let judgments: AiJudgment[] | null = [];
  let usage: Usage | null = null;
  if (asked.length) {
    const text = new Map(sentences.map((s) => [s.sid, s.text]));
    try {
      const out = await deps.judge({
        mode: input.mode,
        title: input.title,
        topic: input.topic ?? "",
        items: asked.map(({ id, verdict, axes }) => ({
          id,
          text: verdict.cand.display,
          sentences: [...new Set([verdict.cand.sids[0], verdict.cand.sids.at(-1)])]
            .filter((sid): sid is string => !!sid).map((sid) => text.get(sid) ?? "").filter(Boolean),
          nearest: verdict.nearest.map((n) => ({ keyword: n.keyword.canonical, similarity: Math.round(n.sim * 100) / 100 })),
          axes: (axes ?? []).map((code) => ({ code, label: axisLabel.get(code) ?? code, hint: hintMap.get(id)?.includes(code) })),
        })),
        legend: axisVecs.filter((a) => a.text).map((a) => ({ code: a.code, text: a.text! })),
      });
      judgments = out.judgments;
      usage = out.usage;
    } catch (e) {
      throw new Error("AI 검증 실패: " + (e instanceof Error ? e.message : String(e)));
    }
  }
  const resolved = resolve(verdicts, asked, judgments, dict, new Set(axisVecs.map((a) => a.code)));
  problems.push(...resolved.problems);
  // AI 가 몇 개를 빠뜨린 것은 실패로 보지 않는다: 나머지는 저장하고 빠진 후보는 다음 실행에서 다시 묻는다 (기존 동작 유지, D057).
  // AI 호출 자체가 실패하면 위에서 오류를 던져 직전 태그를 그대로 둔다.

  // ⑤ 새 키워드: 대표 이름을 임베딩해서 사전의 기존 키워드와 다시 비교 (사전이 같은 뜻으로 불어나지 않게)
  let mergedNew = 0;
  let embedTokens = tokens;
  const createdFinal: { canonical: string; category: KeywordCategory; vector: Vec; origin: Mode; axes: string[] }[] = [];
  const axesFor = [...resolved.axesFor];
  const remap = new Map<string, DictKeyword>();
  if (resolved.created.length) {
    const { vectors: nv, tokens: t2 } = await deps.embed(resolved.created.map((c) => c.canonical));
    embedTokens += t2;
    resolved.created.forEach((c, i) => {
      const near = nearestKeywords(nv[i], dict, 1, PARAMS.sameAs)[0];
      if (near && sameMeaningByForm(c.canonical, near.keyword.canonical)) {
        remap.set(c.canonical, near.keyword);
        mergedNew++;
        if (!near.keyword.axes?.length && c.axes.length) axesFor.push({ canonical: near.keyword.canonical, axes: c.axes });
      } else createdFinal.push({ ...c, vector: nv[i], origin: input.mode });
    });
  }
  const keywords = mergeRemapped(resolved.keywords, remap);
  const learn = resolved.learn.map((l) => ({ ...l,
    canonical: l.canonical && remap.has(l.canonical) ? remap.get(l.canonical)!.canonical : l.canonical,
    context_free: SENS.has(l.surface) || recordAnchors.some((c) => c.surface === l.surface)
      || (contextAware && uncertainEvidence(picked.find((c) => c.surface === l.surface) ?? { sids: [] })) ? false : l.context_free,
  }));

  const contextLearn = input.mode === "student" ? learn.filter((a) => !a.context_free || SENS.has(a.surface))
    .flatMap((a) => {
      const cand = picked.find((c) => c.surface === a.surface);
      return cand ? [{ key: keyFor(cand), surface: a.surface, decision: a.decision, canonical: a.canonical }] : [];
    }) : [];
  const ids = await deps.store.learn(createdFinal, learn, axesFor, contextLearn);
  for (const k of keywords) if (k.keyword_id == null) k.keyword_id = ids.get(k.canonical) ?? null;

  // 축이 없는 키워드(예전에 만든 사전 키워드 등)는 임베딩만으로 가장 가까운 축 하나를 붙인다 (저장하지 않음)
  if (axisVecs.length) {
    for (const k of keywords) {
      if (k.axes.length) continue;
      const hinted = hintsOf(k.canonical).filter((h) => axisLabel.has(h));
      if (hinted.length) { k.axes = hinted.slice(0, 2); continue; }
      const v = dict.find((d) => d.canonical === k.canonical)?.vector ?? vectors.get(k.surfaces[0]?.surface ?? "");
      const top = v ? proposeAxes(v, axisVecs, 1, AXIS_FALLBACK)[0] : undefined;
      if (top) k.axes = [top.code];
    }
  }

  return {
    keywords: keywords.map((k) => ({ ...k, code: keywordCode(k.canonical) })),
    tags: toKeywordTags(keywords),
    stats: { ...resolved.stats, embedded: missing.length, embed_tokens: embedTokens, deferred, merged_new: mergedNew,
      candidate_pool: cands.length, screened_out: screenedOut, record_anchors: recordAnchors.length },
    problems,
    usage,
  };
}

function withKeyword(list: { keyword: DictKeyword; sim: number }[], k: DictKeyword, v: Vec) {
  return list.some((n) => n.keyword.id === k.id) ? list : [{ keyword: k, sim: cosine(v, k.vector) }, ...list].slice(0, PARAMS.nearestK);
}

/** 새로 만들려던 키워드가 기존 키워드와 같은 뜻이면 합친다 */
function mergeRemapped(keywords: FinalKeyword[], remap: Map<string, DictKeyword>): FinalKeyword[] {
  if (!remap.size) return keywords;
  const out = new Map<string, FinalKeyword>();
  for (const k0 of keywords) {
    const target = k0.keyword_id == null ? remap.get(k0.canonical) : undefined;
    const k = target ? { ...k0, canonical: target.canonical, category: target.category, keyword_id: target.id, axes: target.axes?.length ? target.axes : k0.axes } : k0;
    const key = k.canonical.toLowerCase();
    const cur = out.get(key);
    if (!cur) out.set(key, { ...k, sids: [...k.sids], surfaces: [...k.surfaces] });
    else {
      for (const s of k.sids) if (!cur.sids.includes(s)) cur.sids.push(s);
      cur.surfaces.push(...k.surfaces);
    }
  }
  return [...out.values()];
}
