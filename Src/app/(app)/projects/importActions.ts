"use server";

// 거캠 회고록 가져오기 서버 액션. 쓰는 순서와 데이터 형식은 lib/server/gcam-import/README.md 참고.
// 묶기 단계가 40~50초 걸린다. Vercel 함수 제한이 300초(프로젝트 기본값)라 따로 설정하지 않는다.

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/server/auth";
import { afterRecordsChanged } from "@/lib/server/keywords/refresh";
import * as gcam from "@/lib/server/gcam-import/import";

type Result<T> = ({ ok: true } & T) | { ok: false; message: string };

async function attempt<T>(work: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, ...(await work()) };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "처리하지 못했어요." };
  }
}

/** ① 가져오기를 만들고 업로드 주소를 받는다. 화면은 이 주소로 PDF를 PUT 한다. */
export async function startImport(fileName: string) {
  const { supabase, userId } = await requireUser();
  return attempt(() => gcam.startImport(supabase, userId, fileName));
}

/** ② status 가 "ready" 가 될 때까지 반복해서 부른다. 실패해도 다시 부르면 이어서 한다. */
export async function stepImport(id: string) {
  const { supabase } = await requireUser();
  return attempt(async () => ({ import: await gcam.stepImport(supabase, id) }));
}

/**
 * ②' 백그라운드로 끝까지 (D038). 업로드 직후 한 번 부른다. 바로 알 수 있는 실패(쪽 수 한도 등)만 여기서 돌려주고,
 * 읽기·묶기는 응답을 보낸 뒤 서버가 한다. 학생은 창을 닫아도 된다.
 */
export async function runImportInBackground(id: string) {
  const { supabase, userId } = await requireUser();
  const r = await attempt(async () => {
    await gcam.checkImportFile(supabase, id);
    return { import: await gcam.getBrief(supabase, id) };
  });
  if (r.ok) after(() => runAndRefresh(supabase, userId, id));
  // 시작부터 안 되는 파일(쪽 수 초과·PDF 아님·파일 없음)은 '읽는 중'으로 남기지 않는다 (D133)
  else await gcam.discardImport(supabase, id).catch(() => undefined);
  return r;
}

/** 백그라운드 일꾼: 끝까지 읽고 자동 저장(D039)까지 했으면 키워드·연결을 다시 계산한다 */
async function runAndRefresh(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], userId: string, id: string) {
  const status = await gcam.runImport(supabase, id);
  if (status === "saved") await afterRecordsChanged(supabase, userId);
}

/** 멈춘 일꾼을 다시 돌린다 (D038): 읽다가 멈춤 · 다 읽고 자동 저장 전에 멈춤(새 초안만) · 저장하다 멈춤(5분). 실패 표시(D133)는 제외 */
async function kickIfStuck(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], userId: string, v: gcam.ImportBrief) {
  const quiet = Date.now() - new Date(v.updated_at).getTime();
  const stuck = gcam.isStale(v) || (!v.failure && v.status === "ready" && v.auto === true && quiet > 30_000) || (v.status === "saving" && quiet > 5 * 60_000);
  if (!stuck) return;
  // 다시 돌리기 전에 updated_at 을 지금으로: 몇 초 뒤 오는 다음 확인이 일꾼을 또 만들지 않게
  await supabase.from("imports").update({ status: v.status }).eq("id", v.id).eq("status", v.status);
  after(() => runAndRefresh(supabase, userId, v.id));
}

/** 창이 부른다: 이 가져오기의 지금 상태. 멈춰 있으면 다시 돌리고, 함께 올린 다른 회고록이 멈춰 있어도 깨운다 (D133) */
export async function pollImport(id: string) {
  const { supabase, userId } = await requireUser();
  const r = await attempt(async () => ({ import: await gcam.getBrief(supabase, id) }));
  if (!r.ok) return r;
  await kickIfStuck(supabase, userId, r.import);
  const others = await gcam.staleImportIds(supabase, id).catch(() => [] as string[]);
  for (const other of others) {
    await supabase.from("imports").update({ status: "reading" }).eq("id", other).eq("status", "reading");
    after(() => runAndRefresh(supabase, userId, other));
  }
  return r;
}

/** 진행 칩이 부른다 (D137): 아직 결과를 안 본 회고록 전부의 상태. 멈춘 것은 다시 돌린다 */
export async function pollImports() {
  const { supabase, userId } = await requireUser();
  const r = await attempt(async () => ({ imports: await gcam.activeImports(supabase) }));
  if (r.ok) for (const v of r.imports) await kickIfStuck(supabase, userId, v);
  return r;
}

/** 창을 열 때: 아직 결과를 안 본 회고록 전부 (깨우지 않고 읽기만) */
export async function getActiveImports() {
  const { supabase } = await requireUser();
  return attempt(async () => ({ imports: await gcam.activeImports(supabase) }));
}

/** '이대로 진행하기' (D137): 아직 정하지 않은 노트를 지금 놓인 곳 그대로 확정 */
export async function acceptImportAsks(id: string) {
  const { supabase } = await requireUser();
  return attempt(async () => { await gcam.acceptAsks(supabase, id); return { import: await gcam.getBrief(supabase, id) }; });
}

/** 실패로 멈춘 가져오기를 학생이 다시 시도 (D133): 실패 표시를 지우고 일꾼을 다시 돌린다 */
export async function retryImport(id: string) {
  const { supabase, userId } = await requireUser();
  const r = await attempt(async () => {
    await gcam.clearFailure(supabase, id);
    return { import: await gcam.getBrief(supabase, id) };
  });
  if (r.ok) after(() => runAndRefresh(supabase, userId, id));
  return r;
}

/** 예전에 읽어 두고 저장하지 않은 가져오기를 지금 저장 (D039: 검토 없이 자동 저장과 같은 방식) */
export async function saveReadyImport(id: string) {
  const { supabase, userId } = await requireUser();
  const r = await attempt(async () => {
    await gcam.autoSave(supabase, id);
    return { import: await gcam.getBrief(supabase, id) };
  });
  if (r.ok) { revalidatePath("/projects", "layout"); after(() => afterRecordsChanged(supabase, userId)); }
  return r;
}

/** 저장하지 않은 가져오기 버리기 */
export async function discardImport(id: string) {
  const { supabase } = await requireUser();
  return attempt(async () => { await gcam.discardImport(supabase, id); return {}; });
}

/** 확인할 노트에 답: 고른 프로젝트로 옮긴다 */
export async function answerImportAsk(id: string, recordId: string, projectId: string) {
  const { supabase, userId } = await requireUser();
  const r = await attempt(async () => { await gcam.answerAsk(supabase, id, recordId, projectId); return { import: await gcam.getBrief(supabase, id) }; });
  if (r.ok) { revalidatePath("/projects", "layout"); after(() => afterRecordsChanged(supabase, userId)); }
  return r;
}

/** 확인할 노트의 본문: 학생이 읽어 보고 어디 둘지 고르게 (D097). 내 기록만 읽힌다(RLS) */
export async function importNoteText(recordId: string) {
  const { supabase } = await requireUser();
  return attempt(async () => {
    const { data, error } = await supabase.from("records").select("current_version, record_versions ( version, raw_text, sentences )").eq("id", recordId).single();
    if (error) throw new Error("노트를 읽지 못했어요.");
    const v = (data.record_versions as { version: number; raw_text: string | null; sentences: { text: string }[] | null }[]).find((x) => x.version === data.current_version);
    const text = v?.sentences?.length ? v.sentences.map((x) => x.text).join(" ") : v?.raw_text ?? "";
    return { text };
  });
}

/** 결과 창에서 프로젝트를 펼쳤을 때: 이번 가져오기로 그 프로젝트에 들어간 노트 (D102). 내 기록만(RLS) */
export async function importProjectNotes(importId: string, projectId: string) {
  const { supabase } = await requireUser();
  return attempt(async () => {
    const { data: imp, error } = await supabase.from("imports").select("result:draft->result").eq("id", importId).single();
    if (error) throw new Error("가져오기를 찾지 못했어요.");
    const ids: string[] = (imp.result as { created_record_ids?: string[] } | null)?.created_record_ids ?? [];
    if (!ids.length) return { notes: [] as { id: string; title: string; recorded_at: string | null }[] };
    const { data, error: e } = await supabase.from("records").select("id, title, recorded_at").in("id", ids).eq("project_id", projectId).order("recorded_at", { ascending: true });
    if (e) throw new Error("노트를 읽지 못했어요.");
    return { notes: (data ?? []) as { id: string; title: string; recorded_at: string | null }[] };
  });
}

/** 기다리는 동안 알려 준 이번 학기 프로젝트 이름 (D100) */
export async function setImportHints(id: string, hints: string[]) {
  const { supabase } = await requireUser();
  const r = await attempt(() => gcam.setHints(supabase, id, hints));
  if (r.ok && r.stage === "renamed" && r.renamed) revalidatePath("/projects", "layout");
  return r;
}

/** 결과를 봤다 (진행 칩을 내린다) */
export async function markImportSeen(id: string) {
  const { supabase } = await requireUser();
  return attempt(async () => { await gcam.markSeen(supabase, id); return {}; });
}

/** 되돌리기: 이번에 새로 만든 노트·빈 새 프로젝트만 지운다 */
export async function undoImport(id: string) {
  const { supabase, userId } = await requireUser();
  const r = await attempt(async () => ({ result: await gcam.undoImport(supabase, id) }));
  if (r.ok) { revalidatePath("/projects", "layout"); after(() => afterRecordsChanged(supabase, userId)); }
  return r;
}

/** 아직 저장하지 않은 가장 최근 가져오기 (모달을 다시 열 때 · 다른 탭·기기에서도 이어서) */
export async function getActiveImport() {
  const { supabase } = await requireUser();
  return attempt(async () => ({ import: await gcam.activeImport(supabase) }));
}

/** 진행 중이던 가져오기를 다시 열 때 (새로고침 등) */
export async function getImport(id: string) {
  const { supabase } = await requireUser();
  return attempt(async () => ({ import: await gcam.getImport(supabase, id) }));
}

