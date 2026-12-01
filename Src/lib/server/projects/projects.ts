import { cache } from "react";
import { applyTagEdits, groupByCode, hasOverviewText, isSavedOverview, mergeTags, regardTags, upsertEdit, withRejected, type Cited, type StudentField, type ProjectTags, type Sentence, type Source, type Tag, type TagEdit } from "@/lib/core/index.ts";
import type { Db } from "../auth";
import { joinSentences } from "@/lib/core/sentences.ts";
import { TEXT_COLUMN_MAX } from "./records";

export interface ProjectRow {
  id: string;
  title: string;
  topic: string | null;
  start_date: string | null;
  end_date: string | null;
  status: "active" | "done";
  record_count: number;
}

export interface ProjectInput {
  title: string;
  topic: string;
  start_date: string | null;
  end_date: string | null;
  status: "active" | "done";
}

/** 기록 한 건 + 최신 버전의 문장과 병합된 태그 */
export interface RecordView {
  id: string;
  no: number;
  project_id: string;
  kind: string;
  title: string;
  recorded_at: string;
  is_result: boolean;
  url: string | null;
  answer_key: string | null;
  version: number;
  version_id: string | null;
  raw_text: string;
  has_file: boolean;
  /** 원본 파일 종류. 노트 화면이 원본을 어떻게 보여 줄지 정한다 (D061) */
  file_mime: string | null;
  sentences: Sentence[];
  tags: Tag[];
}

/** 개요 6항목. 값은 { text, sids } */
export const OVERVIEW_KEYS = ["role", "activity", "problem", "process", "result", "reflection"] as const;
export type OverviewKey = (typeof OVERVIEW_KEYS)[number];
export type Overview = Record<OverviewKey, string>;

const PROJECT_COLUMNS = "id, title, topic, start_date, end_date, status, records(count)";

type RawProject = Omit<ProjectRow, "record_count"> & { records: { count: number }[] };
const toProjectRow = ({ records, ...p }: RawProject): ProjectRow => ({ ...p, record_count: records[0]?.count ?? 0 });

// ───────── 프로젝트 ─────────

/** 내 프로젝트 목록. 한 요청 안에서 레이아웃과 페이지가 같이 써도 DB는 한 번만 읽는다. */
export const listProjects = cache(async (db: Db): Promise<ProjectRow[]> => {
  const { data, error } = await db.from("projects").select(PROJECT_COLUMNS).order("start_date", { ascending: true });
  if (error) throw new Error(error.message);
  return (data as unknown as RawProject[]).map(toProjectRow);
});

export async function createProject(db: Db, input: ProjectInput): Promise<string> {
  const { data, error } = await db.from("projects").insert(withProjectInput(input)).select("id").single();
  if (error) throw new Error(error.message);
  return data.id;
}

/** 제목·기간·상태만 바꾼다. 기록 버전은 만들지 않는다 (발표 p34). */
export async function updateProject(db: Db, id: string, input: ProjectInput) {
  const { error } = await db.from("projects").update(withProjectInput(input)).eq("id", id);
  if (error) throw new Error(error.message);
}

/** 하위 기록·버전·태그도 함께 지워진다 (DB의 on delete cascade). */
/**
 * 테스트용 전체 비우기 (D136, 임시): 내 프로젝트(→ 기록·버전·태그·연결 cascade)와 회고록 가져오기, 올린 파일을 지운다.
 * 계정·포트폴리오·스크랩은 남긴다. owner_id 로 내 것만 (RLS 도 막는다).
 */
export async function clearAllProjects(db: Db, userId: string) {
  const { data: versions, error: vError } = await db.from("record_versions").select("file_path").eq("owner_id", userId).not("file_path", "is", null);
  if (vError) throw new Error(vError.message);
  const { data: imports, error: iError } = await db.from("imports").select("file_path").eq("owner_id", userId);
  if (iError) throw new Error(iError.message);
  const { error: e1 } = await db.from("imports").delete().eq("owner_id", userId);
  if (e1) throw new Error(e1.message);
  const { data: gone, error: e2 } = await db.from("projects").delete().eq("owner_id", userId).select("id");
  if (e2) throw new Error(e2.message);
  const paths = [...new Set([...(versions ?? []), ...(imports ?? [])].map((v) => v.file_path as string | null).filter((p): p is string => !!p))];
  for (let i = 0; i < paths.length; i += 100) {
    await db.storage.from("records").remove(paths.slice(i, i + 100)).catch((e) => console.error("파일 삭제 실패:", e));
  }
  return { projects: gone?.length ?? 0, files: paths.length };
}

export async function deleteProject(db: Db, id: string) {
  const { error } = await db.from("projects").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

/**
 * 프로젝트 합치기 (D043): from 의 자료·태그·연결 노트를 into 로 옮기고 from 을 없앤다.
 * 가져오기가 한 프로젝트를 둘로 나눴을 때 노트를 하나씩 옮기지 않게. 기간은 둘을 덮도록 넓힌다.
 * from 의 개요(이야기)는 사라진다 — 합친 뒤 into 의 이야기를 다시 정리하면 된다.
 */
export async function mergeProject(db: Db, fromId: string, intoId: string) {
  if (fromId === intoId) throw new Error("같은 프로젝트예요.");
  const { data: both, error } = await db.from("projects").select("id, title, topic, start_date, end_date, status").in("id", [fromId, intoId]);
  if (error) throw new Error(error.message);
  const from = both.find((p) => p.id === fromId), into = both.find((p) => p.id === intoId);
  if (!from || !into) throw new Error("프로젝트를 찾지 못했어요.");

  // 기록을 먼저 옮긴다 (남의 프로젝트면 RLS 가 여기서 막는다). 태그(기록 버전에 달린 것)도 같이
  const moved = await db.from("records").update({ project_id: intoId }).eq("project_id", fromId).select("id");
  if (moved.error) throw new Error(moved.error.message);
  const tags = await db.from("experiences").update({ project_id: intoId }).eq("project_id", fromId).not("record_version_id", "is", null);
  if (tags.error) throw new Error(tags.error.message);

  // 연결 노트: from 에 걸린 노트를 into 에도 걸고(이미 있으면 그대로) from 쪽 연결은 지운다
  const links = await db.from("note_projects").select("note_id").eq("project_id", fromId);
  if (links.error) throw new Error(links.error.message);
  if (links.data.length) {
    const up = await db.from("note_projects").upsert(links.data.map((l) => ({ note_id: l.note_id, project_id: intoId })), { onConflict: "note_id,project_id", ignoreDuplicates: true });
    if (up.error) throw new Error(up.error.message);
  }

  // 기간은 둘을 모두 덮도록
  const min = (a: string | null, b: string | null) => (!a ? b : !b ? a : a < b ? a : b);
  const max = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);
  const span = await db.from("projects").update({ start_date: min(into.start_date, from.start_date), end_date: max(into.end_date, from.end_date) }).eq("id", intoId);
  if (span.error) throw new Error(span.error.message);

  await deleteProject(db, fromId);
  return { moved: moved.data.length, into: into.title };
}

const withProjectInput = (input: ProjectInput) => ({
  ...input,
  topic: input.topic || null,
});

// ───────── 기록 ─────────

/**
 * 기록 목록을 최신 버전 기준으로 읽는다. projectId 를 주지 않으면 내 기록 전체.
 * 태그는 출처별(rule · ai · student)로 저장된 것을 병합한 결과다.
 */
export async function listRecords(db: Db, projectId?: string): Promise<RecordView[]> {
  let query = db
    .from("records")
    .select(
      `id, no, project_id, kind, title, recorded_at, is_result, url, answer_key, current_version,
       record_versions ( id, version, raw_text, extracted_text, file_path, file_mime, sentences, experiences ( tags, source ) )`,
    )
    .order("recorded_at", { ascending: false })
    .order("no", { ascending: false });
  if (projectId) query = query.eq("project_id", projectId);

  const [{ data, error }, edits] = await Promise.all([query, loadTagEdits(db, projectId)]);
  if (error) throw new Error(error.message);

  const rows: RecordView[] = data.map((r) => {
    const latest = r.record_versions.find((v) => v.version === r.current_version);
    const bySource: Partial<Record<Source, Tag[]>> = {};
    for (const e of latest?.experiences ?? []) bySource[e.source as Source] = e.tags as Tag[];

    return {
      id: r.id,
      no: r.no,
      project_id: r.project_id,
      kind: r.kind,
      title: r.title,
      recorded_at: r.recorded_at,
      is_result: r.is_result,
      url: r.url,
      answer_key: r.answer_key,
      version: r.current_version,
      version_id: latest?.id ?? null,
      // 파일 기록은 추출한 글. 학생이 고쳤으면 고친 글(raw_text). 칸이 꽉 찼으면(긴 글) 문장으로 전체를 다시 만든다 (D053)
      raw_text: fullText(latest?.raw_text || latest?.extracted_text || "", (latest?.sentences ?? []) as Sentence[]),
      has_file: !!latest?.file_path,
      file_mime: latest?.file_path ? (latest.file_mime ?? null) : null,
      sentences: (latest?.sentences ?? []) as Sentence[],
      tags: mergeTags(bySource),
    };
  });

  // 학생이 프로젝트 태그를 빼고 넣은 것을 여기 한 곳에서 적용한다: 화면·그래프·추천·포트폴리오·개요 AI 가 같은 태그를 본다 (D072)
  if (!edits.size) return rows;
  const byProject = new Map<string, RecordView[]>();
  for (const r of rows) byProject.set(r.project_id, [...(byProject.get(r.project_id) ?? []), r]);
  const edited = new Map<string, RecordView>();
  for (const [pid, list] of byProject) for (const r of applyTagEdits(list, edits.get(pid) ?? [])) edited.set(r.id, r);
  return rows.map((r) => edited.get(r.id) ?? r);
}

/** 프로젝트별 태그 편집 (학생 행의 tags 칸). projectId 를 주면 그 프로젝트만 */
export async function loadTagEdits(db: Db, projectId?: string): Promise<Map<string, TagEdit[]>> {
  let q = db.from("experiences").select("project_id, tags").is("record_version_id", null).eq("source", "student");
  if (projectId) q = q.eq("project_id", projectId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return new Map(data.filter((r) => Array.isArray(r.tags) && r.tags.length).map((r) => [r.project_id, r.tags as TagEdit[]]));
}

/** 태그 편집 하나를 저장한다. 학생 행이 없으면 만든다 (개요 글은 비워 둔 채) */
export async function saveTagEdit(db: Db, projectId: string, edit: TagEdit | { code: string; clear: true }) {
  const { data: row, error } = await db
    .from("experiences")
    .select("id, tags")
    .eq("project_id", projectId)
    .is("record_version_id", null)
    .eq("source", "student")
    .maybeSingle();
  if (error) throw new Error(error.message);
  const tags = upsertEdit((row?.tags as TagEdit[] | null) ?? [], edit);
  const result = row
    ? await db.from("experiences").update({ tags }).eq("id", row.id)
    : await db.from("experiences").insert({ project_id: projectId, source: "student", tags, fields: {} });
  if (result.error) throw new Error(result.error.message);
}

/** 프로젝트 태그 = 그 프로젝트 모든 기록의 최신 버전 태그를 합친 것 */
export function toProjectTags(records: RecordView[]): ProjectTags[] {
  const byProject = new Map<string, Tag[]>();
  for (const r of records) {
    byProject.set(r.project_id, [...(byProject.get(r.project_id) ?? []), ...r.tags]);
  }
  // 저장된 축 태그에 지금의 바로잡기 규칙을 적용해서 쓴다 (lib/core/keywords/resolve.ts regardTags)
  return [...byProject].map(([id, tags]) => ({ id, tags: groupByCode(regardTags(tags)) }));
}

// ───────── 개요 ─────────

/**
 * 프로젝트 개요 6항목. 학생이 저장한 개요가 있으면 그것만 쓰고, 없으면 AI 값.
 * (학생이 일부러 비운 칸에 AI 글이 되살아나지 않도록 항목별로 섞지 않는다)
 */
export async function getOverview(db: Db, projectId: string): Promise<Overview> {
  const { data, error } = await db
    .from("experiences")
    .select("fields, source")
    .eq("project_id", projectId)
    .is("record_version_id", null);
  if (error) throw new Error(error.message);
  return pickOverview(data);
}

/** AI 개요를 만들 때 있던 기록 버전 목록 (없으면 null) — 그 뒤로 바뀐 자료 수를 센다 (D085) */
export async function getAiOverviewRefs(db: Db, projectId: string): Promise<string[] | null> {
  const { data, error } = await db.from("experiences").select("input_refs").eq("project_id", projectId).is("record_version_id", null).eq("source", "ai").maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.input_refs as string[] | null) ?? null;
}

/** 화면에 보이는 개요가 누구 것인지: 학생이 저장한 개요 · AI 초안 · 없음 (D084) */
export async function getOverviewSource(db: Db, projectId: string): Promise<"student" | "ai" | null> {
  const { data, error } = await db.from("experiences").select("fields, source").eq("project_id", projectId).is("record_version_id", null);
  if (error) throw new Error(error.message);
  if (data.some((r) => r.source === "student" && isSavedOverview(r.fields))) return "student";
  return data.some((r) => r.source === "ai") ? "ai" : null;
}

/** 마스코트 칸에서 답한 글을, 학생이 저장한 개요가 있으면 그 칸에도 넣는다 — 칩과 개요가 어긋나지 않게 (D083) */
export async function setStudentOverviewField(db: Db, projectId: string, key: OverviewKey, text: string) {
  const prev = await getStudentOverview(db, projectId);
  if (!prev) return; // 저장한 개요가 없으면 AI 초안을 몰래 확정하지 않는다
  // 이미 쓴 글이 있으면 덮어쓰지 않고 뒤에 잇는다 — 학생이 쓴 더 긴 글이 말없이 사라지지 않게
  const before = prev[key]?.text?.trim() ?? "";
  const answer = text.trim();
  const merged = !before ? answer : before.includes(answer) ? before : `${before}\n${answer}`;
  const fields = { ...prev, [key]: { ...(prev[key] ?? {}), text: merged, sids: [] } };
  await writeOverview(db, projectId, "student", fields);
}

/** 개요 행들(출처별) 중 학생 행 > AI 행 하나를 골라 글만 꺼낸다 */
export function pickOverview(rows: { fields: unknown; source: string }[]): Overview {
  // 학생이 저장한 개요가 있으면(모두 비웠어도) 그것만. 태그 편집만 담은 학생 행은 개요가 아니다 (D072 · D079)
  const row = rows.find((r) => r.source === "student" && isSavedOverview(r.fields)) ?? rows.find((r) => r.source === "ai");
  const fields = (row?.fields ?? {}) as Partial<Record<OverviewKey, { text?: string }>>;
  return Object.fromEntries(OVERVIEW_KEYS.map((key) => [key, fields[key]?.text ?? ""])) as Overview;
}

/** AI 가 만든 개요 6항목 (근거 문장 ID 포함). 없으면 null */
export async function getAiOverview(db: Db, projectId: string): Promise<AiOverview | null> {
  const { data, error } = await db
    .from("experiences")
    .select("fields")
    .eq("project_id", projectId)
    .is("record_version_id", null)
    .eq("source", "ai")
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.fields as AiOverview) ?? null;
}

export type AiOverview = Record<OverviewKey, Cited>;

/** 학생이 고친 개요를 저장한다 (source=student). */
export async function saveOverview(db: Db, projectId: string, overview: Overview) {
  // 학생이 AI 글을 고쳐 저장하면 그 AI 글을 '버린 표현'으로 남겨, 다음 정리에서 되풀이하지 않게 한다 (D073)
  const [ai, prev] = await Promise.all([getAiOverview(db, projectId), getStudentOverview(db, projectId)]);
  const fields = withRejected(OVERVIEW_KEYS, overview, ai, prev);
  await writeOverview(db, projectId, "student", fields);
}

/** 학생이 저장한 개요 행의 항목들 (버린 AI 표현 포함). 저장한 적이 없으면 null */
export async function getStudentOverview(db: Db, projectId: string): Promise<Record<string, StudentField> | null> {
  const { data, error } = await db
    .from("experiences")
    .select("fields")
    .eq("project_id", projectId)
    .is("record_version_id", null)
    .eq("source", "student")
    .maybeSingle();
  if (error) throw new Error(error.message);
  // 저장한 적 있는 개요면 6칸이 모두 비어도 돌려준다: 버린 AI 표현이 사라지지 않게 (D081)
  return data && isSavedOverview(data.fields) ? (data.fields as Record<string, StudentField>) : null;
}

/** 프로젝트 개요 행을 출처별로 한 줄씩 저장한다 (있으면 고침) */
export async function writeOverview(db: Db, projectId: string, source: "ai" | "student", fields: object, inputRefs?: string[]) {
  const { data: existing, error } = await db
    .from("experiences")
    .select("id")
    .eq("project_id", projectId)
    .is("record_version_id", null)
    .eq("source", source)
    .maybeSingle();
  if (error) throw new Error(error.message);

  const row = { fields, ...(inputRefs && { input_refs: inputRefs }) };
  const result = existing
    ? await db.from("experiences").update(row).eq("id", existing.id)
    : await db.from("experiences").insert({ project_id: projectId, source, ...row });
  if (result.error) throw new Error(result.error.message);
}

function fullText(column: string, sentences: Sentence[]): string {
  return column.length >= TEXT_COLUMN_MAX ? joinSentences(sentences) : column;
}
