// 포트폴리오 유형 (D138): 거캠용(한 학기 학습 기록집) / 사회진출용(자기 PR)
//
// 저장 형식은 바꾸지 않는다. 유형은 기존 칸 묶음(variant)에 고정 연결된다.
//   거캠용     = detailed 10칸 (배경·목표·역할·과정·결정·시행착오·피드백·결과·성찰·다음) → 과정과 성장
//   사회진출용 = simple 6칸   (한 줄 소개·문제·역할·과정·결과·배운 점)                  → 역할·기여·성과
// 예전에 저장한 '상세형'은 거캠용, '간단형'은 사회진출용으로 열린다 (_meta.variant 값 그대로).
//
// 이 파일은 화면·문서가 함께 쓰는 순수 계산만 둔다 (테스트: tests/portfolio-ui/purpose.test.ts).

import type { PortfolioSource } from "../../lib/core/index.ts";
import type { ContentMap, FileInfo, ProjectContent, SecKey, Variant } from "./compose.ts";

export type Purpose = "gcam" | "career";

export const purposeOf = (v: Variant): Purpose => (v === "detailed" ? "gcam" : "career");
export const variantOf = (p: Purpose): Variant => (p === "gcam" ? "detailed" : "simple");

export const PURPOSE_INFO: Record<Purpose, { label: string; full: string; desc: string; tagline: string; points: string[] }> = {
  gcam: {
    label: "거캠용",
    full: "거캠용 포트폴리오",
    desc: "한 학기 동안의 프로젝트 활동과 배움, 성장 과정을 정리하는 기록 포트폴리오",
    tagline: "과정 · 성장 중심",
    points: ["표지 · 한 학기 돌아보기", "프로젝트별 배경 → 과정 → 시행착오 → 결과 → 성찰", "과정 사진과 결과물을 설명과 함께", "학기 전체 회고"],
  },
  career: {
    label: "사회진출용",
    full: "사회진출용 포트폴리오",
    desc: "나의 강점과 역량, 프로젝트 성과를 효과적으로 보여주는 포트폴리오",
    tagline: "역량 · 성과 중심",
    points: ["자기소개 표지 · 핵심 역량", "강점: 역량 → 활동 → 증빙 프로젝트", "대표 사례: 문제 · 내 역할 · 기여 · 성과", "역량 종합 · 앞으로의 방향"],
  },
};

/** 편집 화면·문서에서 쓰는 유형별 칸 이름 (서식 정의의 key 는 그대로) */
export const PURPOSE_LABEL: Record<Purpose, Partial<Record<SecKey, { label: string; guide?: string }>>> = {
  gcam: {
    d_problem: { label: "활동 배경 · 처음 발견한 문제", guide: "처음 어떤 문제를 발견했고, 왜 이 활동을 시작했나요?" },
    d_goal: { label: "목표 · 처음 세운 계획", guide: "무엇을 하려 했고 처음엔 어떤 형태로 기획했나요?" },
    d_role: { label: "내가 맡은 일", guide: "팀에서 내가 맡아 직접 한 일" },
    d_process: { label: "조사 · 기획 · 제작 과정", guide: "무엇을 배우고, 어떤 방법·도구로 조사·기획·제작했나요? (시간 순서대로)" },
    d_decision: { label: "진행한 활동과 결정", guide: "어떤 순서로 진행했고 중간에 무엇을 왜 정했나요?" },
    d_trial: { label: "시행착오 · 어려웠던 점", guide: "막혔던 점과 그 원인, 다시 시도한 방법" },
    d_feedback: { label: "피드백 · 방향 전환", guide: "받은 피드백과 그 뒤 고친 점" },
    d_result: { label: "결과물", guide: "최종적으로 만든 것과 그 특징, 남은 한계" },
    d_learning: { label: "배움과 성찰", guide: "새로 배운 개념, 달라진 생각" },
    d_next: { label: "다음에 이어 갈 것", guide: "다음 학기·다음 프로젝트에서 해 보고 싶은 것" },
  },
  career: {
    intro: { label: "한 줄 요약 (한눈에)", guide: "무엇을 왜 했고 무엇을 만들었는지 한 문장. 사례 첫머리에 크게 들어가요." },
    problem: { label: "해결하고자 한 문제 · 목표", guide: "어떤 문제를 보고 무엇을 목표로 했나요?" },
    role: { label: "내가 맡은 역할", guide: "내가 맡고 직접 한 일 (팀 활동과 구분)" },
    process: { label: "구체적 기여 · 해결 과정", guide: "어떤 방법으로 문제를 풀었고, 막힌 점을 어떻게 넘었나요?" },
    result: { label: "결과물 · 성과", guide: "만든 것과 확인한 변화" },
    learn: { label: "이 경험으로 얻은 것", guide: "이 경험으로 배운 점·달라진 점" },
  },
};

/** 거캠용 프로젝트 쪽: 시간 흐름 6단계 (빈 칸은 건너뛰고, 단계 안 칸이 다 비면 단계째 뺀다) */
export const GCAM_STAGES: { no: string; title: string; en: string; keys: SecKey[]; figs?: "process" | "result" }[] = [
  { no: "01", title: "배경과 목표", en: "BACKGROUND", keys: ["d_problem", "d_goal"] },
  { no: "02", title: "내가 맡은 일", en: "MY ROLE", keys: ["d_role"] },
  { no: "03", title: "조사 · 기획 · 제작 과정", en: "PROCESS", keys: ["d_process", "d_decision"], figs: "process" },
  { no: "04", title: "시행착오와 방향 전환", en: "TRIAL & CHANGE", keys: ["d_trial", "d_feedback"] },
  { no: "05", title: "결과물", en: "OUTCOME", keys: ["d_result"], figs: "result" },
  { no: "06", title: "배움과 성찰", en: "REFLECTION", keys: ["d_learning", "d_next"] },
];

/** 사회진출용 사례 쪽 순서 (intro 는 '한눈에' 상자로 따로) */
export const CAREER_KEYS: SecKey[] = ["problem", "role", "process", "result", "learn"];

// ───── 이미지

export interface Fig { file: FileInfo; caption: string; size: "large" | "small"; stage: "process" | "result"; /** 학생이 고른 자리 ("" = 기본 자리) */ at: string }
const isPhoto = (f: FileInfo) => f.kind === "photo" && f.has_file;

/**
 * 문서에 들어갈 사진 (학생이 고른 증빙 순서 그대로).
 *   거캠용: 결과물 표시 자료는 '결과물' 단계, 나머지는 '과정' 단계. 첫 과정 사진·첫 결과 사진은 크게, 나머지는 나란히.
 *   사회진출용: 대표 이미지(cover) 하나만 크게, 나머지는 선별해 최대 4장 나란히.
 *   layout 에 학생이 정한 값이 있으면 그것을 따른다.
 */
export function figuresOf(c: ProjectContent | undefined, files: FileInfo[], purpose: Purpose): { hero: Fig | null; figs: Fig[] } {
  const byId = new Map(files.map((f) => [f.id, f]));
  const chosen = (c?.evidence ?? []).map((id) => byId.get(id)).filter((f): f is FileInfo => !!f && isPhoto(f));
  const coverF = c?.cover ? byId.get(c.cover) : undefined;
  const mk = (f: FileInfo, size: "large" | "small"): Fig => ({
    file: f, caption: (c?.captions?.[f.id] ?? "").trim(), size: c?.layout?.[f.id] ?? size, stage: f.is_result ? "result" : "process", at: c?.place?.[f.id] ?? "",
  });
  if (purpose === "career") {
    const heroF = coverF && isPhoto(coverF) ? coverF : chosen.find((f) => f.is_result) ?? chosen[0];
    const hero = heroF ? { ...mk(heroF, "large"), size: "large" as const } : null;
    // 기본 자리(사이드 패널·증빙)는 선별해 4장까지, 학생이 자리를 고른 사진은 모두
    const rest = chosen.filter((f) => f.id !== heroF?.id).map((f) => mk(f, "small"));
    return { hero, figs: [...rest.filter((g) => g.at && g.at !== "side"), ...rest.filter((g) => !g.at || g.at === "side").slice(0, 4)] };
  }
  // 거캠용: 대표 이미지는 패널·표지에서 쓰고, 본문에는 고른 사진을 단계별로 (대표 이미지가 증빙에도 있으면 본문에도 나온다)
  const seen = { process: false, result: false };
  const figs = chosen.map((f) => {
    const st = f.is_result ? "result" : "process";
    const first = !seen[st]; seen[st] = true;
    return mk(f, first ? "large" : "small");
  });
  return { hero: coverF && isPhoto(coverF) ? mk(coverF, "large") : null, figs };
}

/** 작은 사진은 두 장씩 한 줄로 묶는다 (큰 사진은 혼자 한 줄). 순서는 유지 */
export function figRows(figs: Fig[]): Fig[][] {
  const rows: Fig[][] = [];
  let pair: Fig[] = [];
  for (const f of figs) {
    if (f.size === "large") { if (pair.length) { rows.push(pair); pair = []; } rows.push([f]); continue; }
    pair.push(f);
    if (pair.length === 2) { rows.push(pair); pair = []; }
  }
  if (pair.length) rows.push(pair);
  return rows;
}

// ───── 사회진출용 역량 표: 역량 → 관련 활동 → 증빙 프로젝트 (기록 근거가 있는 것만)

export interface Competency { name: string; activity: string; pids: string[] }

const firstSentence = (t: string | undefined) => ((t ?? "").replace(/\s+/g, " ").match(/[^.!?。]+[.!?。]?/) ?? [""])[0].trim();

/**
 * 역량 이름 = 학생이 고른 핵심 키워드(skills) 중 기록 태그로도 확인되는 것 → 없으면 여러 프로젝트에 반복된 기록 태그.
 * 관련 활동 = 그 태그가 나온 프로젝트 중 대표(featured) → 첫 프로젝트의 '내가 맡은 역할' 첫 문장 (없으면 과정 첫 문장).
 * 근거 프로젝트가 하나도 없는 키워드는 표에 넣지 않는다 (근거 없는 역량 주장 금지).
 */
export function competencies(ps: PortfolioSource[], content: ContentMap, skills: string[], max = 6): Competency[] {
  const featured = new Set(ps.filter((p) => content[p.id]?.featured).map((p) => p.id));
  const has = (p: PortfolioSource, t: string) => p.tags.some((x) => x === t);
  const cands: string[] = [];
  for (const s of skills) if (ps.some((p) => has(p, s)) && !cands.includes(s)) cands.push(s);
  const count = new Map<string, number>();
  for (const p of ps) for (const t of new Set(p.tags)) count.set(t, (count.get(t) ?? 0) + 1);
  for (const [t] of [...count].sort((a, b) => b[1] - a[1])) if (!cands.includes(t)) cands.push(t);
  const out: Competency[] = [];
  const used = new Set<string>();
  const sents = (t: string | undefined) => ((t ?? "").replace(/\s+/g, " ").match(/[^.!?。]+[.!?。]?/g) ?? []).map((x) => x.trim()).filter((x) => x.length >= 6);
  for (const name of cands) {
    if (out.length >= max) break;
    const pids = ps.filter((p) => has(p, name)).map((p) => p.id).sort((a, b) => Number(featured.has(b)) - Number(featured.has(a)));
    if (!pids.length) continue;
    // 관련 활동: 근거 프로젝트의 역할·과정 문장 중 역량 이름이 들어간 문장 → 아직 안 쓴 문장 → 첫 문장 (같은 문장이 표에 반복되지 않게)
    const pool = pids.flatMap((pid) => [...sents(content[pid]?.role), ...sents(content[pid]?.process)]);
    const word = name.split(/\s+/)[0];
    const activity = pool.find((x) => x.includes(word) && !used.has(x)) ?? pool.find((x) => !used.has(x)) ?? pool[0] ?? firstSentence(content[pids[0]]?.role);
    if (activity) used.add(activity);
    out.push({ name, activity, pids });
  }
  return out;
}

/** 여러 프로젝트에 반복해서 나온 기록 태그 (역량 종합 표) */
export function repeatedTags(ps: PortfolioSource[], min = 2): [string, string[]][] {
  const m = new Map<string, string[]>();
  for (const p of ps) for (const t of new Set(p.tags)) m.set(t, [...(m.get(t) ?? []), p.id]);
  return [...m].filter(([, ids]) => ids.length >= min).sort((a, b) => b[1].length - a[1].length);
}

/** 학기 표시 기본값: 담은 프로젝트 기간에서 (3~8월 시작 = 1학기, 그 밖 = 2학기). 학생이 적은 값이 있으면 그것 */
export function semesterOf(ps: Pick<PortfolioSource, "start_date">[]): string {
  const starts = ps.map((p) => p.start_date).filter((x): x is string => !!x).sort();
  if (!starts.length) return "";
  const [y, m] = [Number(starts[0].slice(0, 4)), Number(starts[0].slice(5, 7))];
  return m >= 3 && m <= 8 ? `${y}년 1학기` : `${m <= 2 ? y - 1 : y}년 2학기`;
}

// ───── 사진 자리 (편집 화면의 '위치' 고르기, D138)

/** 프로젝트 쪽에서 고를 수 있는 자리. value 는 content.place 에 저장되는 값 */
export function placeOptions(purpose: Purpose): { value: string; label: string }[] {
  const base = { value: "", label: purpose === "gcam" ? "기본 (과정 사진은 과정, 결과물은 결과물 단계)" : "기본 (사이드 패널 · 증빙)" };
  if (purpose === "gcam") {
    return [base, { value: "top", label: "활동 첫머리" },
      ...GCAM_STAGES.flatMap((st) => st.keys.map((k) => ({ value: k, label: `${st.no} ${st.title} · ${PURPOSE_LABEL.gcam[k]?.label ?? k} 다음` }))),
      { value: "end", label: "활동 마지막" }];
  }
  return [base, { value: "top", label: "한눈에 · 대표 이미지 다음" },
    ...CAREER_KEYS.map((k) => ({ value: k, label: `${PURPOSE_LABEL.career[k]?.label ?? k} 다음` })),
    { value: "end", label: "사례 마지막 (본문)" }];
}

/** 표지·소개·마지막 장에 고정하는 사진의 자리 이름 */
export const PIN_LABEL: Record<Purpose, Record<"cover" | "intro" | "closing", string>> = {
  gcam: { cover: "표지 대표 이미지", intro: "한 학기 돌아보기", closing: "학기 전체 회고" },
  career: { cover: "표지 대표 이미지", intro: "나의 강점과 역량", closing: "역량 종합 · 앞으로의 방향" },
};
