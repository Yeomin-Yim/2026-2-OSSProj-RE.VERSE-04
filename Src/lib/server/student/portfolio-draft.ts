// 포트폴리오 AI 초안 (간단형 6 · 상세형 10칸). D111 에서 portfolio-ai.ts 에서 옮김: STAR 두 단계 + 지금 방식(classic)
// AI 원본은 portfolios.draft 에, 학생이 고친 글은 content 에 저장된다 (content 저장은 화면이 한다).

import { cleanStarFacts, evidenceText, STAR_FACTS_PROMPT, STAR_FACTS_SCHEMA, STAR_WRITE_PROMPT, starFactsText, STRUCTURED_DRAFT_PROMPT, STRUCTURED_DRAFT_SCHEMA, validateStructuredDraft, type StarFacts, type StructuredDraft } from "../../core/index.ts";
import { callJson } from "../openai.ts";
import type { Db } from "../auth";
import { getOverview, listRecords, OVERVIEW_KEYS, type RecordView } from "../projects/projects";

export type ProjectAiDraft = StructuredDraft;

/** classic 16칸 한 번 쓰기의 추론 강도 (D058) */
const DRAFT_EFFORT = (process.env.PORTFOLIO_DRAFT_EFFORT as "none" | "low" | undefined) ?? "none";
const OVERVIEW_LABEL: Record<string, string> = { role: "역할", activity: "활동", problem: "문제", process: "과정", result: "결과", reflection: "회고" };

/**
 * 초안 방식 (D111): star = ① STAR 사실 뽑기 → ② 칸 쓰기 (기본), classic = 한 번에 16칸 (D058).
 * 둘 다 결과는 같은 형식·같은 근거 검증을 거친다.
 */
export type DraftMode = "star" | "classic";
// 기본은 한 번에 쓰기(classic). STAR 두 단계는 비교해 보니 더 느리고 낫지 않아 꺼 둔다 (D112). PORTFOLIO_DRAFT_MODE=star 로 켤 수 있다
const DRAFT_MODE: DraftMode = process.env.PORTFOLIO_DRAFT_MODE === "star" ? "star" : "classic";
const STAR_EFFORT = (process.env.PORTFOLIO_STAR_EFFORT as "none" | "low" | "medium" | undefined) ?? "low";

/** 초안을 만들어 portfolios.draft[projectId] 에 저장하고 돌려준다 */
export async function draftProject(db: Db, portfolioId: string, projectId: string): Promise<ProjectAiDraft> {
  const { fields } = await generateDraft(db, projectId, DRAFT_MODE);
  await saveDraft(db, portfolioId, projectId, fields);
  return fields;
}

/** 저장하지 않고 만든다 (비교 화면에서도 쓴다) */
export async function generateDraft(db: Db, projectId: string, mode: DraftMode): Promise<{ fields: ProjectAiDraft; problems: string[]; facts?: StarFacts; ms: number }> {
  const t0 = Date.now();
  const [rawRecords, overview, projectRow] = await Promise.all([listRecords(db, projectId), getOverview(db, projectId),
    db.from("projects").select("title, topic").eq("id", projectId).single()]);
  if (projectRow.error) throw new Error(projectRow.error.message);
  // 학생이 '결과물로 표시'한 기록은 제목에 표시해 결과(R)의 근거로 먼저 쓰게 한다 (D111)
  const records = rawRecords.map((r) => (r.is_result ? { ...r, title: "[결과물] " + r.title } : r));
  const { text, known } = evidenceText(records);
  if (!known.size) throw new Error("초안을 쓸 기록 문장이 없어요. 프로젝트에 자료를 먼저 추가해 주세요.");

  const ov = OVERVIEW_KEYS.filter((k) => overview[k]).map((k) => `- ${OVERVIEW_LABEL[k]}: ${overview[k]}`).join("\n") || "(없음)";
  const head = `## 프로젝트 정보 (근거 문장 대신 사용하지 않음)\n제목: ${projectRow.data.title}\n주제: ${projectRow.data.topic ?? ""}\n\n## 개요 (참고)\n${ov}`;
  const evidence = new Map<string, string>(records.flatMap((r: RecordView) => r.sentences)
    .filter((s: RecordView["sentences"][number]) => known.has(s.sid))
    .map((s: RecordView["sentences"][number]) => [s.sid, s.text]));
  const titles = [projectRow.data.title, projectRow.data.topic ?? "", ...rawRecords.map((r) => r.title)].join("\n");

  let facts: StarFacts | undefined;
  let prompt: string;
  let effort: "none" | "low" | "medium" = DRAFT_EFFORT;
  if (mode === "star") {
    const { json, usage } = await callJson<unknown>("portfolio_star_facts", STAR_FACTS_SCHEMA, [{ type: "input_text", text: `${STAR_FACTS_PROMPT}\n\n${head}\n\n## 기록\n${text}` }], STAR_EFFORT);
    console.info("포트폴리오 STAR 사실 사용량:", usage);
    facts = cleanStarFacts(json, evidence);
    // ② 는 사실 목록을 주 재료로, 근거 문장 원문도 함께 준다(구체적 표현을 살리게). 원문은 사실 목록에 쓰인 문장만
    const used = new Set(Object.values(facts).flat().flatMap((f) => f.sids));
    const quoted = [...used].map((sid) => `[${sid}] ${evidence.get(sid)}`).join("\n");
    prompt = `${STAR_WRITE_PROMPT}\n\n${head}\n\n## STAR 사실\n${starFactsText(facts)}\n\n## 사실의 근거 문장 원문\n${quoted}`;
    effort = STAR_EFFORT;
  } else {
    prompt = `${STRUCTURED_DRAFT_PROMPT}\n\n${head}\n\n## 기록\n${text}`;
  }

  const ask = async () => {
    const { json, usage } = await callJson<ProjectAiDraft>("portfolio_draft", STRUCTURED_DRAFT_SCHEMA, [{ type: "input_text", text: prompt }], effort);
    console.info(`포트폴리오 초안(${mode}) 사용량:`, usage);
    return validateStructuredDraft(json, evidence, titles);
  };
  let { draft: fields, problems } = await ask();
  // 근거 ID 를 통째로 빼먹은 응답(근거 없음 4칸 이상)은 한 번 더 받는다: 그대로 두면 칸이 거의 다 빈다 (D058, 측정 3회 중 1회)
  if (problems.filter((p) => p.includes(": 근거 없음 →")).length >= 4) {
    console.warn("포트폴리오 초안: 근거 ID 가 빠진 응답이라 다시 받음", problems);
    ({ draft: fields, problems } = await ask());
  }
  if (problems.length) console.warn("포트폴리오 초안 바로잡음:", problems);
  return { fields, problems, facts, ms: Date.now() - t0 };
}

async function saveDraft(db: Db, portfolioId: string, projectId: string, fields: ProjectAiDraft) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data, error } = await db.from("portfolios").select("draft, updated_at").eq("id", portfolioId).single();
    if (error) throw new Error(error.message);
    const { data: saved, error: saveError } = await db
      .from("portfolios")
      .update({ draft: { ...(data.draft ?? {}), [projectId]: fields }, updated_at: new Date().toISOString() })
      .eq("id", portfolioId)
      .eq("updated_at", data.updated_at)
      .select("id");
    if (saveError) throw new Error(saveError.message);
    if (saved?.length) return;
    await new Promise((r) => setTimeout(r, 50 + Math.random() * 150));
  }
  throw new Error("초안을 저장하지 못했어요 (동시에 저장하는 작업이 많아요). 다시 시도해 주세요.");
}
