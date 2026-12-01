"use server";

// 마스코트 채팅 (베타, D113) 서버 액션
import { requireUser } from "@/lib/server/auth";
import { chat, readQuota, type AssistAction, type ChatMsg } from "@/lib/server/assistant/assistant";
import * as notes from "@/lib/server/student/notes";
import { listProjects } from "@/lib/server/projects";
import { revalidatePath } from "next/cache";

export async function assistantQuota() {
  const { supabase, userId } = await requireUser();
  const q = await readQuota(supabase, userId).catch(() => ({ used: 0, left: 0, convs: [] as string[], turnsLeft: 0 }));
  return { left: q.left, convs: q.convs, turnsLeft: q.turnsLeft };
}

export async function assistantChat(convId: string, history: ChatMsg[], page: { path: string; projectId?: string | null; variant?: "simple" | "detailed" | null; template?: "portfolio" | "altform" | null; doc?: string | null }):
  Promise<{ ok: true; reply: string; actions: AssistAction[]; left: number; turnsLeft: number } | { ok: false; message: string }> {
  const { supabase, userId } = await requireUser();
  try {
    const clean = history.slice(-20).map((m) => ({ role: m.role === "assistant" ? "assistant" as const : "user" as const, text: String(m.text ?? "").slice(0, 2000) }));
    return { ok: true, ...(await chat(supabase, userId, String(convId).slice(0, 64), clean, { path: String(page.path ?? "/").slice(0, 120), projectId: page.projectId ?? null, variant: page.variant === "detailed" ? "detailed" : page.variant === "simple" ? "simple" : null, template: page.template === "altform" ? "altform" : page.template === "portfolio" ? "portfolio" : null, doc: page.doc ? String(page.doc).slice(0, 80) : null })) };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "답을 받지 못했어요." };
  }
}

/** 제안 적용: 진로탐색 노트 만들기 */
export async function assistantCreateNote(title: string, body: string, projectId: string) {
  const { supabase } = await requireUser();
  try {
    // 진로탐색 노트는 프로젝트 하나 이상에 붙는다: AI 가 고르지 않았으면 가장 최근 프로젝트에
    const pid = projectId || (await listProjects(supabase)).at(-1)?.id;
    if (!pid) throw new Error("노트를 붙일 프로젝트가 없어요. 프로젝트를 먼저 만들어 주세요.");
    const n = await notes.createGraphNote(supabase, title.slice(0, 80), [pid]);
    if (body.trim()) await notes.updateGraphNote(supabase, n.id, { body: body.slice(0, 2000) });
    revalidatePath("/", "layout");
    return { ok: true as const, id: n.id };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : "노트를 만들지 못했어요." };
  }
}
