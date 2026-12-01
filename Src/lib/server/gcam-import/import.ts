// 거캠 회고록 가져오기: 업로드 → OCR(끊겨도 이어서) → 묶기 → 확정 저장.
// 진행 상태는 imports 표 한 행에 있다 (supabase/migrations/0006_imports.sql). 화면이 쓰는 형식은 README.md 참고.

import { IMPORT_GONE_MESSAGE, IMPORT_RETRY_DELAYS_MS, IMPORT_STALE_MS, importFailureMessage, type ImportFailure, cleanHints, matchHints, hash, nearlySame, noteText, textSimilarity, parseSessions, placeUnsure, sourceKeys, type AskSeed, type GcamUnit } from "@/lib/core/index.ts";
import type { Db } from "../auth";
import { createProject } from "../projects/projects";
import { createRecord, deleteRecord, moveRecord, updateRecordText } from "../projects/records";
import { deleteProject } from "../projects/projects";
import { GENERAL_PROJECT, buildDraft, type Draft, type ImportResult } from "./draft";
import { ocrPages, pageCount, type OcrUnit } from "./ocr";
import { PDFDocument } from "pdf-lib";

const BUCKET = "records";
/** OCR 한 번에 보내는 쪽 수 (10쪽 ≈ 20초) */
const BATCH = 1; // 쪽마다 따로 보내 동시에 읽는다 (10쪽: 한 번에 18초 → 1쪽씩 4초, 판단기록 D22)
/** stepImport 한 번에 동시에 보내는 OCR 호출 수. 30쪽 ≈ 25초 */
const PARALLEL = 24;
/** 비용 상한 (120쪽 ≈ $0.45). 한 학기 회고록은 40~75쪽 */
const MAX_PAGES = 120;

export type ImportStatus = "reading" | "ready" | "saving" | "saved";

export interface ImportView {
  id: string;
  file_name: string;
  status: ImportStatus;
  page_count: number | null;
  pages_done: number;
  /** status 가 ready 이후일 때만 */
  draft: Draft | null;
  /** 노트 본문 미리보기용. noteText(units, note.unit_ids) */
  units: GcamUnit[];
  /** 마지막으로 진행된 때. 백그라운드 일꾼이 멈췄는지 판단한다 (D038) */
  updated_at: string;
}

const VIEW_COLUMNS = "id, file_name, status, page_count, pages_done, draft, units, updated_at";

/** 진행 칩용 가벼운 모양 (units·draft 는 크니까 빼고) */
export interface ImportBrief {
  id: string;
  file_name: string;
  status: ImportStatus;
  page_count: number | null;
  pages_done: number;
  updated_at: string;
  /** 저장한 뒤의 결과 (D039) */
  result: ImportResult | null;
  /** 읽다가 실패해 멈춘 이유 (D133). 있으면 화면이 안내와 버튼을 보여 준다 */
  failure: ImportFailure | null;
  /** 이 버전에서 만든 초안인지 (아니면 예전 초안: 학생이 저장/버리기) */
  auto: boolean | null;
}
const BRIEF_COLUMNS = "id, file_name, status, page_count, pages_done, updated_at, result:draft->result, auto:draft->auto, failure:draft->failure";

/** 백그라운드 한 번에 쓰는 시간. 함수 한도(300초) 안에서 끝내고, 남은 일은 다음 kick 이 잇는다 */
const RUN_BUDGET_MS = 250_000;

export { isImportStale as isStale } from "@/lib/core/index.ts";

/** 가져오기 한 건을 만들고, 브라우저가 PDF를 직접 올릴 주소를 돌려준다 (서버 액션 본문 한도 1MB를 피한다). */
export async function startImport(db: Db, userId: string, fileName: string) {
  const id = crypto.randomUUID();
  const path = `${userId}/imports/${id}.pdf`;
  const { error } = await db.from("imports").insert({ id, file_name: fileName, file_path: path });
  if (error) throw new Error(error.message);
  const { data, error: urlError } = await db.storage.from(BUCKET).createSignedUploadUrl(path);
  if (urlError) throw new Error(urlError.message);
  return { id, path, token: data.token, uploadUrl: data.signedUrl };
}

/** 아직 결과를 안 본 내 가져오기 전부 (D137): 칩·창이 여러 회고록을 한꺼번에 보여 준다. 오래된 것부터 */
export async function activeImports(db: Db): Promise<ImportBrief[]> {
  const since = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
  const { data, error } = await db
    .from("imports")
    .select(BRIEF_COLUMNS)
    .in("status", ["reading", "ready", "saving", "saved"])
    .gte("created_at", since)
    .order("created_at", { ascending: true })
    .limit(20);
  if (error) throw new Error(error.message);
  return ((data ?? []) as ImportBrief[])
    .filter((b) => !(b.status === "saved" && (!b.result || b.result.seen || b.result.undone)))
    .map(toBrief);
}

/** 내 가져오기 중 아직 저장하지 않은 가장 최근 한 건 (진행 칩 · 이어서 열기). 7일이 지난 것은 잊는다 */
export async function activeImport(db: Db): Promise<ImportBrief | null> {
  const since = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
  const { data, error } = await db
    .from("imports")
    .select(BRIEF_COLUMNS)
    .in("status", ["reading", "ready", "saving", "saved"])
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const b = data ? toBrief(data as ImportBrief) : null;
  // 저장까지 끝났고 학생이 결과를 봤거나 되돌렸으면 더 보여 줄 것이 없다
  if (b?.status === "saved" && (!b.result || b.result.seen || b.result.undone)) return null;
  return b;
}

export async function getBrief(db: Db, id: string): Promise<ImportBrief> {
  const { data, error } = await db.from("imports").select(BRIEF_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error(IMPORT_GONE_MESSAGE); // 지웠거나 다른 계정의 것 (D133)
  return toBrief(data as ImportBrief);
}

/** 화면으로 보내기 전에 실패의 실제 오류 문장(detail·log)은 뺀다: 조직 ID 같은 내부 정보가 섞일 수 있다. DB에만 남긴다 */
function toBrief(b: ImportBrief): ImportBrief {
  if (!b.failure) return b;
  const { message, missing, at } = b.failure;
  return { ...b, failure: { message, missing, at } };
}

/** 내 다른 가져오기 중 읽다가 멈춘 것 (진행 칩은 하나만 보므로, 확인할 때 함께 깨운다 · D133) */
export async function staleImportIds(db: Db, exceptId: string): Promise<string[]> {
  const before = new Date(Date.now() - IMPORT_STALE_MS).toISOString();
  const since = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
  const { data } = await db
    .from("imports")
    .select("id, failure:draft->failure")
    .eq("status", "reading")
    .lt("updated_at", before)
    .gte("created_at", since)
    .neq("id", exceptId)
    .limit(5);
  return ((data ?? []) as { id: string; failure: unknown }[]).filter((x) => !x.failure).map((x) => x.id);
}

/** 실패로 표시한다. 읽는 동안 draft 에는 hints 만 있으니 함께 둔다 */
async function markFailed(db: Db, id: string, missing: boolean, detail: string, log: string[]) {
  const { data } = await db.from("imports").select("draft").eq("id", id).eq("status", "reading").maybeSingle();
  if (!data) return;
  const failure: ImportFailure = { message: importFailureMessage(missing), missing, at: new Date().toISOString(), detail: detail.slice(0, 500), log: log.slice(-5) };
  await db.from("imports").update({ draft: { ...((data.draft as object | null) ?? {}), failure } }).eq("id", id).eq("status", "reading");
}

/** 학생이 '다시 시도'를 눌렀다: 실패 표시를 지운다. 일꾼은 부른 쪽(서버 액션)이 다시 돌린다 */
export async function clearFailure(db: Db, id: string) {
  const { data, error } = await db.from("imports").select("draft").eq("id", id).eq("status", "reading").maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error(IMPORT_GONE_MESSAGE);
  const { failure: _drop, ...rest } = ((data.draft as Record<string, unknown> | null) ?? {});
  void _drop;
  const { error: e } = await db.from("imports").update({ draft: rest }).eq("id", id).eq("status", "reading");
  if (e) throw new Error(e.message);
}

/** 시작 전에 바로 알 수 있는 실패(쪽 수 한도·PDF 아님)를 확인한다. 학생에게 그 자리에서 알려 주기 위해 */
export async function checkImportFile(db: Db, id: string) {
  const { data: row, error } = await db.from("imports").select("file_path, page_count").eq("id", id).single();
  if (error) throw new Error(error.message);
  if (row.page_count) return;
  const pdf = await download(db, row.file_path);
  let total: number;
  try { total = await pageCount(pdf); } catch { throw new Error("PDF를 열 수 없어요. '거캐머의 하루'에서 내려받은 PDF가 맞는지 확인해 주세요."); }
  if (total > MAX_PAGES) throw new Error(`${MAX_PAGES}쪽까지 가져올 수 있어요. (이 파일은 ${total}쪽)`);
  await db.from("imports").update({ page_count: total }).eq("id", id).is("page_count", null);
}

/**
 * 백그라운드 일꾼 (D038): ready 가 되거나 시간 예산을 다 쓸 때까지 stepImport 를 반복한다.
 * 오류가 나면 5초·15초 뒤 다시 해 보고, 그래도 안 되면 실패로 표시한다 (D133). 실패 표시는 칩·창이 안내로 보여 주고,
 * 학생이 '다시 시도'를 누를 때까지 다시 돌리지 않는다. PDF가 서버에 없으면 기다리지 않고 바로 실패로 둔다.
 * 시간 예산을 다 써서 멈춘 것(오류 아님)은 예전처럼 진행 확인이 kick 으로 잇는다.
 */
export async function runImport(db: Db, id: string, budgetMs = RUN_BUDGET_MS) {
  const until = Date.now() + budgetMs;
  let pdf: Uint8Array | undefined;
  const errors: string[] = [];
  for (let fails = 0; ; ) {
    try {
      if (!pdf) {
        const { data: source, error: sourceError } = await db.from("imports").select("file_path").eq("id", id).maybeSingle();
        if (sourceError) throw new Error(sourceError.message);
        if (!source) return "gone"; // 학생이 멈췄다(지웠다)
        pdf = await download(db, source.file_path);
      }
      const v = await stepImport(db, id, pdf);
      fails = 0;
      if (v.status === "ready" && v.draft?.auto) { await autoSave(db, id); return "saved"; }
      if (v.status !== "reading") return v.status;
      // 남은 시간이 한 단계(읽기 ≈ 25초, 묶기 ≈ 50초)보다 적으면 다음 kick 에 넘긴다
      if (until - Date.now() < 70_000) {
        console.warn("거캠 가져오기 시간 예산 소진, 다음 진행 확인 때 이어서:", id, `${v.pages_done}/${v.page_count}쪽`);
        return "reading";
      }
    } catch (e) {
      console.error("거캠 가져오기 백그라운드 오류:", id, e);
      const missing = e instanceof MissingPdfError;
      const detail = e instanceof Error ? e.message : String(e);
      errors.push(`${new Date().toISOString()} ${detail}`.slice(0, 300));
      const wait = IMPORT_RETRY_DELAYS_MS[fails++];
      if (missing || wait === undefined || until - Date.now() < wait + 70_000) {
        await markFailed(db, id, missing, detail, errors).catch(() => undefined);
        return "failed";
      }
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

export async function getImport(db: Db, id: string): Promise<ImportView> {
  const { data, error } = await db.from("imports").select(VIEW_COLUMNS).eq("id", id).single();
  if (error) throw new Error(error.message);
  return data as ImportView;
}

/**
 * 다음 단계를 한 번 진행한다. 화면은 status 가 ready 가 될 때까지 반복해 부른다.
 *   reading: 아직 안 읽은 쪽을 최대 BATCH×PARALLEL 쪽 OCR → units 에 덧붙임
 *   다 읽었으면: U번호를 붙이고 묶기(약 40~50초) → draft 저장, status = ready
 * 도중에 실패해도 저장된 쪽은 남아 있어서, 다시 부르면 이어서 한다.
 */
export async function stepImport(db: Db, id: string, sourcePdf?: Uint8Array): Promise<ImportView> {
  const { data: row, error } = await db
    .from("imports")
    .select("file_path, status, page_count, pages_done, units, usage, draft")
    .eq("id", id)
    .single();
  if (error) throw new Error(error.message);
  if (row.status !== "reading") return getImport(db, id);
  /** 읽는 동안 draft 칸에는 학생이 알려 준 프로젝트 이름만 있다 (D100) */
  const hints: string[] = (row.draft as { hints?: string[] } | null)?.hints ?? [];

  const pdf = sourcePdf ?? await download(db, row.file_path);
  const total: number = row.page_count ?? (await pageCount(pdf));
  if (total > MAX_PAGES) throw new Error(`${MAX_PAGES}쪽까지 가져올 수 있어요. (이 파일은 ${total}쪽)`);

  if (row.pages_done < total) {
    const ranges = Array.from({ length: PARALLEL }, (_, i) => row.pages_done + i * BATCH + 1)
      .filter((from) => from <= total)
      .map((from) => [from, Math.min(total, from + BATCH - 1)] as const);
    // A 150MB PDF parsed 24 times in parallel can exhaust server memory. Share one parsed document per step.
    const parsed = await PDFDocument.load(pdf);
    const results = await Promise.all(ranges.map(([a, b]) => ocrPages(pdf, a, b, undefined, parsed)));
    const done = ranges.at(-1)![1];
    // pages_done 이 그대로일 때만 덧붙인다: 같은 단계가 두 번 동시에 불려도 쪽이 겹치지 않는다
    const { error: saveError } = await db
      .from("imports")
      .update({
        page_count: total,
        pages_done: done,
        units: [...row.units, ...results.flatMap((r) => r.units)],
        usage: [...row.usage, ...results.map((r) => r.usage)],
      })
      .eq("id", id)
      .eq("pages_done", row.pages_done);
    if (saveError) throw new Error(saveError.message);
    return getImport(db, id);
  }

  // 다 읽음 → 묶기
  const units: GcamUnit[] = (row.units as OcrUnit[])
    .toSorted((a, b) => a.page - b.page) // 같은 쪽 안의 순서는 유지된다 (stable sort)
    .map((u, i) => ({ id: `U${String(i + 1).padStart(4, "0")}`, ...u }));
  const built = await buildDraft(units, await existingProjects(db), hints);
  // 묶는 동안 학생이 이름을 더 적었을 수 있다: 저장 직전에 다시 읽어 함께 둔다 (autoSave 가 닮은 제목을 바꾼다)
  const { data: latest } = await db.from("imports").select("draft").eq("id", id).single();
  const draft: Draft = { ...built.draft, auto: true, hints: (latest?.draft as { hints?: string[] } | null)?.hints ?? hints }; // 검토 없이 자동 저장할 초안 (D039)
  const usage = built.usage;
  const { error: saveError } = await db
    .from("imports")
    .update({ status: "ready", units, draft, usage: [...row.usage, ...usage] })
    .eq("id", id)
    .eq("status", "reading");
  if (saveError) throw new Error(saveError.message);
  return getImport(db, id);
}

/**
 * 학생이 고친 초안을 저장한다. 두 번 눌러도, 도중에 실패해 다시 눌러도, 새 PDF로 다시 가져와도 중복이 생기지 않는다.
 *   - 프로젝트: existing_project_id → 같은 제목의 내 프로젝트 → 새로 만들기
 *   - 미분류로 남은 노트: '일반 활동' 프로젝트로
 *   - 노트: 같은 칸(source_key)의 기록이 없으면 새로 만든다. 있으면 거캠 본문이 바뀐 경우에만 새 버전.
 *     학생이 앱에서 고친 노트(지금 본문 ≠ 가져오기가 쓴 본문)는 건드리지 않는다.
 *     이미 있는 기록은 프로젝트를 옮기지 않는다 (학생이 옮겨 둔 것을 되돌리지 않기 위해)
 * 노트 본문은 서버에 저장된 OCR 원문으로 만든다. 화면이 보낸 것은 제목·날짜·묶음(unit_ids)뿐이다.
 */
export async function confirmImport(db: Db, id: string, draft: Draft, asks: AskSeed[] = []) {
  // 잠금: ready → saving. 저장 중 서버가 죽어 saving 에 멈췄으면 5분 뒤 다시 허용
  const stale = new Date(Date.now() - 5 * 60_000).toISOString();
  const { data: row, error } = await db
    .from("imports")
    .update({ status: "saving" })
    .eq("id", id)
    .or(`status.eq.ready,and(status.eq.saving,updated_at.lt.${stale})`)
    .select("units")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) throw new Error("이미 저장했거나 저장 중이에요.");

  try {
    const units = row.units as GcamUnit[];
    const known = new Set(units.map((u) => u.id));
    const used = new Set<string>();
    for (const n of [...draft.projects.flatMap((p) => p.notes), ...draft.unassigned]) {
      if (!n.unit_ids.length || !n.title.trim()) throw new Error("제목이나 내용이 빈 노트가 있어요.");
      for (const u of n.unit_ids) {
        if (!known.has(u) || used.has(u)) throw new Error("초안이 올바르지 않아요. 새로고침 후 다시 시도해 주세요.");
        used.add(u);
      }
    }

    const targets = [
      ...draft.projects.flatMap((p) => p.notes.map((n) => ({ ...n, cls: p.origin === "subject", project: { id: p.existing_project_id, title: p.title } }))),
      ...draft.unassigned.map((n) => ({ ...n, cls: true, project: { id: draft.general_project_id, title: GENERAL_PROJECT } })),
    ];
    const keys = sourceKeys(parseSessions(units).sessions, targets.map((t) => t.unit_ids));
    const { data: saved, error: keyError } = await db
      .from("records")
      .select("id, project_id, source_key, source_hash, current_version, record_versions ( version, body_hash, raw_text )")
      .in("source_key", keys.filter((k) => k !== null));
    if (keyError) throw new Error(keyError.message);
    const byKey = new Map(saved.map((r) => [r.source_key, r]));

    // 프로젝트는 새로 만들 노트가 있을 때만 찾거나 만든다 (다시 가져오기에서 빈 프로젝트가 생기지 않게)
    const { data: mine, error: listError } = await db.from("projects").select("id, title");
    if (listError) throw new Error(listError.message);
    // 새로 만드는 프로젝트의 기간 = 그 프로젝트에 들어가는 노트의 첫 날짜 ~ 마지막 날짜 (목록 정렬·기간 표시용, 판단기록 D24)
    const span = new Map<string, { from: string; to: string }>();
    for (const t of targets) {
      if (!t.date) continue;
      const k = t.project.id ?? t.project.title.trim();
      const cur = span.get(k);
      span.set(k, { from: !cur || t.date < cur.from ? t.date : cur.from, to: !cur || t.date > cur.to ? t.date : cur.to });
    }
    // 마지막 노트가 한 달 넘게 지난 프로젝트는 '완료'로 만든다 (지난 학기 회고록을 올린 경우)
    const done = (to?: string) => !!to && Date.now() - Date.parse(to) > 30 * 86_400_000;
    const createdProjects: string[] = [];
    const resolve = async ({ id: existingId, title }: { id: string | null; title: string }) => {
      const found = mine.find((p) => p.id === existingId) ?? mine.find((p) => p.title.trim() === title.trim());
      if (found) return found.id;
      const when = span.get(existingId ?? title.trim());
      const created = { id: await createProject(db, { title: title.trim(), topic: "", start_date: when?.from ?? null, end_date: when?.to ?? null, status: done(when?.to) ? "done" : "active" }), title };
      mine.push(created);
      createdProjects.push(created.id);
      return created.id;
    };

    const count = { created: 0, updated: 0, unchanged: 0, kept: 0 };
    const createdIds: string[] = [];
    const updatedFrom: { id: string; version: number; hash: string | null }[] = []; // 되돌리기용: 갱신 전 버전
    const recordOf = new Map<string, string>(); // 첫 칸 → 기록 id (확인할 노트 찾기)
    const perProject = new Map<string, number>();
    const bump = (pid: string) => perProject.set(pid, (perProject.get(pid) ?? 0) + 1);
    const classLike = new Set<string>(); // 과목·일반 활동 프로젝트 (결과 창에서 한 줄로 접는다, D045)
    // 새 노트가 들어갈 프로젝트를 먼저 정한다(만들기 포함, 순서대로 — 같은 새 프로젝트를 두 번 만들지 않게)
    const plan = targets.map((t, i) => {
      const text = noteText(units, t.unit_ids);
      const found = keys[i] ? byKey.get(keys[i]) : undefined;
      // 같은 칸(날짜·시간·순서) 키인데 글이 전혀 다르면 다른 노트다 — 다른 학생의 같은 날 회고록 등.
      // 덮어쓰지 않고 새 노트로 둔다(키 없이: 같은 키는 하나만 가질 수 있다) (D039, 시험 중 실제로 25개를 덮어쓴 일이 있었다)
      const foreign = !!found && textSimilarity(text, found.record_versions.find((v) => v.version === found.current_version)?.raw_text ?? "") < 0.5;
      return { t, i, text, foreign, existing: foreign ? undefined : found, pid: null as string | null };
    });
    for (const p of plan) if (!p.existing) p.pid = await resolve(p.t.project);

    // 저장은 6개씩 동시에 (29개 하나씩 24초 → 수 초, D045)
    const work = async ({ t, i, text, foreign, existing, pid }: (typeof plan)[number]) => {
      if (existing) {
        recordOf.set(t.unit_ids[0], existing.id);
        bump(existing.project_id);
        if (t.cls) classLike.add(existing.project_id);
        const cur = existing.record_versions.find((v) => v.version === existing.current_version);
        const current = cur?.body_hash;
        if (current !== existing.source_hash) count.kept++; // 학생이 앱에서 고친 노트: 건드리지 않는다
        // 같은 회고록을 다시 읽으면 OCR 이 글자 몇 개를 다르게 읽는다. 그 정도는 같은 글로 보고 새 버전을 만들지 않는다 (D039)
        else if (hash(text) === existing.source_hash || nearlySame(text, cur?.raw_text ?? "")) count.unchanged++;
        else {
          await updateRecordText(db, existing.id, text);
          updatedFrom.push({ id: existing.id, version: existing.current_version, hash: existing.source_hash });
          const { error: hashError } = await db.from("records").update({ source_hash: hash(text) }).eq("id", existing.id);
          if (hashError) throw new Error(hashError.message);
          count.updated++;
        }
        return;
      }
      const rid = await createRecord(db, {
        project_id: pid!,
        kind: "reflection",
        title: t.title.trim(),
        text,
        recorded_at: t.date ?? undefined,
        source_key: foreign ? undefined : keys[i] ?? undefined,
      });
      createdIds.push(rid);
      recordOf.set(t.unit_ids[0], rid);
      bump(pid!);
      if (t.cls) classLike.add(pid!);
      count.created++;
    };
    const queue = [...plan];
    await Promise.all(Array.from({ length: Math.min(6, queue.length) }, async () => {
      for (let job = queue.shift(); job; job = queue.shift()) await work(job);
    }));

    // 결과 (D039): 결과 창 · 확인할 노트 · 되돌리기
    const titleOf = (pid: string) => mine.find((p) => p.id === pid)?.title ?? "";
    const idOf = (title: string) => (title.trim() === GENERAL_PROJECT ? mine.find((p) => p.title.trim() === GENERAL_PROJECT)?.id : mine.find((p) => p.title.trim() === title.trim())?.id);
    const result: ImportResult = {
      ...count,
      projects: [...perProject].map(([pid, notes]) => ({ id: pid, title: titleOf(pid), notes, isNew: createdProjects.includes(pid), classLike: classLike.has(pid) })).sort((a, b) => b.notes - a.notes),
      asks: asks.flatMap((a) => {
        const rid = recordOf.get(a.unit);
        if (!rid) return [];
        const options = a.options.flatMap((t) => { const pid = idOf(t); return pid ? [{ id: pid, title: t }] : []; });
        return options.length > 1 ? [{ record_id: rid, title: a.title, question: a.question, current: options[0].id, options }] : [];
      }),
      created_record_ids: createdIds,
      created_project_ids: createdProjects,
      updated_from: updatedFrom,
    };
    const { error: doneError } = await db.from("imports").update({ status: "saved", draft: { ...draft, result } }).eq("id", id);
    if (doneError) throw new Error(doneError.message);
    return { ...count, result };
  } catch (e) {
    await db.from("imports").update({ status: "ready" }).eq("id", id);
    throw e;
  }
}

/** 묶기 AI 에게 줄 내 프로젝트: 제목·주제·최근 노트 제목 5개 (학기 간 이어 붙이기 판단용) */
async function existingProjects(db: Db) {
  const { data, error } = await db
    .from("projects")
    .select("id, title, topic, records ( title, recorded_at )")
    .order("recorded_at", { referencedTable: "records", ascending: false })
    .limit(5, { referencedTable: "records" });
  if (error) throw new Error(error.message);
  return data.map((p) => ({
    id: p.id,
    title: p.title,
    ...(p.topic ? { topic: p.topic } : {}),
    ...(p.records.length ? { recent_notes: p.records.map((r) => r.title) } : {}),
  }));
}

/** Storage 에 PDF가 없다 (업로드가 끝나지 않았거나 지워짐). 다시 해도 소용없다 */
class MissingPdfError extends Error {}

async function download(db: Db, path: string) {
  const { data, error } = await db.storage.from(BUCKET).download(path);
  if (error) {
    const status = String((error as { status?: unknown; statusCode?: unknown }).statusCode ?? (error as { status?: unknown }).status ?? "");
    if (/not.?found/i.test(error.message) || status === "404" || status === "400") throw new MissingPdfError(importFailureMessage(true));
    throw new Error(`PDF를 내려받지 못했어요: ${error.message}`);
  }
  return new Uint8Array(await data.arrayBuffer());
}

// ───────── 자동 저장 이후 (D039) ─────────

/** 다 읽은 초안을 검토 없이 저장한다. 애매한 노트는 placeUnsure 로 자리를 정하고 '확인할 노트'로 남긴다 */
export async function autoSave(db: Db, id: string) {
  const { data, error } = await db.from("imports").select("status, draft").eq("id", id).single();
  if (error) throw new Error(error.message);
  // saving 에 멈춘 것은 confirmImport 의 잠금이 5분 뒤 다시 허용한다
  if ((data.status !== "ready" && data.status !== "saving") || !data.draft) return null;
  // 학생이 알려 준 이름과 닮은 새 프로젝트 제목은 학생의 말로 (D100). 묶음은 그대로, 이름만
  const named = data.draft as Draft;
  if (named.hints?.length) {
    const fresh = named.projects.filter((p) => p.origin === "ai" && !p.existing_project_id);
    const map = matchHints(fresh.map((p) => p.title), named.hints);
    for (const p of fresh) p.title = map.get(p.title) ?? p.title;
  }
  const placed = placeUnsure(named);
  return confirmImport(db, id, placed.draft as Draft, placed.asks);
}

async function readResult(db: Db, id: string): Promise<{ draft: Draft; result: ImportResult }> {
  const { data, error } = await db.from("imports").select("status, draft").eq("id", id).single();
  if (error) throw new Error(error.message);
  const draft = data.draft as Draft | null;
  if (data.status !== "saved" || !draft?.result) throw new Error("아직 저장되지 않은 가져오기예요.");
  return { draft, result: draft.result };
}
async function writeResult(db: Db, id: string, draft: Draft, result: ImportResult) {
  const { error } = await db.from("imports").update({ draft: { ...draft, result } }).eq("id", id);
  if (error) throw new Error(error.message);
}

/**
 * 학생이 기다리는 동안 이번 학기 프로젝트 이름을 알려 준다 (D100).
 *   읽는 중·묶은 뒤 저장 전: draft.hints 에 둔다 → 묶기 AI 참고 / 저장 직전 닮은 제목을 이 말로
 *   이미 저장됨: 이번에 새로 만든 프로젝트 중 닮은 제목을 바로 바꾼다 (AI 를 다시 부르지 않음)
 */
export async function setHints(db: Db, id: string, list: string[]): Promise<{ stage: "before" | "renamed"; renamed: number }> {
  const hints = cleanHints(list);
  const { data, error } = await db.from("imports").select("status, draft").eq("id", id).single();
  if (error) throw new Error(error.message);
  if (data.status === "reading" || data.status === "ready") {
    const { error: e } = await db.from("imports").update({ draft: { ...((data.draft as object | null) ?? {}), hints } }).eq("id", id).eq("status", data.status);
    if (e) throw new Error(e.message);
    return { stage: "before", renamed: 0 };
  }
  if (data.status !== "saved") return { stage: "before", renamed: 0 };
  const { draft, result } = await readResult(db, id);
  const fresh = result.projects.filter((p) => p.isNew && !p.classLike);
  const map = matchHints(fresh.map((p) => p.title), hints);
  for (const p of fresh) {
    const title = map.get(p.title);
    if (!title) continue;
    const { error: e } = await db.from("projects").update({ title }).eq("id", p.id);
    if (e) throw new Error(e.message);
  }
  await writeResult(db, id, { ...draft, hints }, { ...result, projects: result.projects.map((p) => ({ ...p, title: map.get(p.title) ?? p.title })) });
  return { stage: "renamed", renamed: map.size };
}

/** 확인할 노트에 답: 고른 프로젝트로 옮긴다 */
export async function answerAsk(db: Db, id: string, recordId: string, projectId: string) {
  const { draft, result } = await readResult(db, id);
  const ask = result.asks.find((a) => a.record_id === recordId);
  if (!ask) throw new Error("이미 답한 노트예요.");
  // AI 후보가 아니어도 내 프로젝트면 둘 수 있다 (D134). 남의 프로젝트는 RLS 로 안 보인다
  if (!ask.options.some((o) => o.id === projectId)) {
    const { data: mine } = await db.from("projects").select("id").eq("id", projectId).maybeSingle();
    if (!mine) throw new Error("그 프로젝트를 찾지 못했어요. 프로젝트 목록을 새로 고친 뒤 다시 골라 주세요.");
  }
  if (projectId !== ask.current) await moveRecord(db, recordId, projectId);
  await writeResult(db, id, draft, { ...result, asks: result.asks.map((a) => (a.record_id === recordId ? { ...a, current: projectId, answered: true } : a)) });
}

/** 아직 정하지 않은 노트를 지금 놓인 곳 그대로 확정 (D137 '이대로 진행하기') */
export async function acceptAsks(db: Db, id: string) {
  const { draft, result } = await readResult(db, id);
  if (!result.asks.some((a) => !a.answered)) return;
  await writeResult(db, id, draft, { ...result, asks: result.asks.map((a) => ({ ...a, answered: true })) });
}

/** 결과를 봤다 (칩을 내린다) */
export async function markSeen(db: Db, id: string) {
  const { draft, result } = await readResult(db, id);
  if (!result.seen) await writeResult(db, id, draft, { ...result, seen: true });
}

/**
 * 되돌리기: 이번에 새로 만든 노트와, 그래서 비게 된 새 프로젝트만 지운다.
 * 원래 있던 기록·이번에 갱신만 된 기록·학생이 고친 노트는 건드리지 않는다.
 */
export async function undoImport(db: Db, id: string) {
  const { draft, result } = await readResult(db, id);
  if (result.undone) return result;
  for (const rid of result.created_record_ids) await deleteRecord(db, rid);
  // 이번에 갱신한 노트는 갱신 전 버전으로 (새로 생긴 버전 행은 지운다. 그 뒤에 학생이 또 고쳤으면 건드리지 않는다)
  for (const u of result.updated_from ?? []) {
    const { data: rec, error: recError } = await db.from("records").select("current_version").eq("id", u.id).maybeSingle();
    if (recError) throw new Error(recError.message);
    if (!rec || rec.current_version !== u.version + 1) continue;
    const { error: e1 } = await db.from("records").update({ current_version: u.version, source_hash: u.hash }).eq("id", u.id);
    if (e1) throw new Error(e1.message);
    const { error: e2 } = await db.from("record_versions").delete().eq("record_id", u.id).gt("version", u.version);
    if (e2) throw new Error(e2.message);
  }
  for (const pid of result.created_project_ids) {
    const { count, error } = await db.from("records").select("id", { count: "exact", head: true }).eq("project_id", pid);
    if (error) throw new Error(error.message);
    if (!count) await deleteProject(db, pid);
  }
  const next = { ...result, undone: true, seen: true };
  await writeResult(db, id, draft, next);
  return next;
}

/** 예전에 읽어 두고 저장하지 않은 가져오기를 버린다 (원본 PDF 도 지움) */
export async function discardImport(db: Db, id: string) {
  const { data, error } = await db.from("imports").select("status, file_path").eq("id", id).single();
  if (error) throw new Error(error.message);
  if (data.status === "saved" || data.status === "saving") throw new Error("이미 저장한 가져오기는 되돌리기를 써 주세요.");
  await db.storage.from(BUCKET).remove([data.file_path]).catch(() => undefined);
  const { error: delError } = await db.from("imports").delete().eq("id", id);
  if (delError) throw new Error(delError.message);
}
