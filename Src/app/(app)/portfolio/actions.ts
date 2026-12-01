"use server";

import { requireUser } from "@/lib/server/auth";
import { savePortfolio as save, type PortfolioPatch } from "@/lib/server/student/portfolio";
import { draftAltContent as draftAlt, draftProfileField as draftProfile, refineText as refine, type ProfileAiField } from "@/lib/server/student/portfolio-ai";
import { draftProject as draft } from "@/lib/server/student/portfolio-draft";
import type { RefineMode } from "@/lib/core/index.ts";

/** 포트폴리오 저장 (portfolios 표). 처음 저장이면 새 줄을 만들고 id 를 돌려준다. */
export async function savePortfolio(id: string | null, patch: PortfolioPatch) {
  const { supabase } = await requireUser();
  try {
    const data = await save(supabase, id, patch);
    return { ok: true, message: "", data };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "저장하지 못했어요." };
  }
}

/** 프로젝트 한 개의 AI 초안 (문제 · 내 역할과 과정 · 결과와 회고). 근거 없는 섹션은 비어서 온다 */
export async function draftProject(portfolioId: string, projectId: string) {
  const { supabase } = await requireUser();
  try {
    return { ok: true as const, data: await draft(supabase, portfolioId, projectId) };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : "초안을 만들지 못했어요." };
  }
}

/** ✦ 문장 다듬기: 제안만 돌려준다 (저장 없음). 원문에 없는 숫자·영문이 생기면 실패로 돌려준다 */
export async function refineText(mode: RefineMode, text: string) {
  await requireUser();
  try {
    return { ok: true as const, data: await refine(mode, String(text).slice(0, 1000)) };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : "다듬지 못했어요." };
  }
}

/** 대체서식 ③ 활동내용 AI 초안 (D110). 저장은 화면이 한다 */
export async function draftAltContent(projectId: string, limit = 100) {
  const { supabase } = await requireUser();
  try {
    return { ok: true as const, data: await draftAlt(supabase, projectId, Math.min(300, Math.max(30, limit))) };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : "활동내용을 쓰지 못했어요." };
  }
}

/** 표지·나의 소개 칸 AI (D118). 저장은 화면이 한다 */
export async function draftProfileField(field: ProfileAiField, projectIds: string[], written: string) {
  const { supabase } = await requireUser();
  try {
    return { ok: true as const, data: await draftProfile(supabase, field, projectIds.slice(0, 8), String(written ?? "").slice(0, 8000)) };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : "쓰지 못했어요." };
  }
}
