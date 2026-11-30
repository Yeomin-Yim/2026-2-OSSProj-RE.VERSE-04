// 학생이 프로젝트 태그를 빼고 넣은 기록 (D072).
// 프로젝트의 학생 행(experiences, record_version_id 없음, source=student)의 tags 칸에 둔다.
// 문장 단위가 아니라 프로젝트 단위라서, 기록이 새 버전이 되거나 키워드를 다시 정리해도 그대로 유지된다.

import type { Tag } from "../types.ts";
import { keywordCode } from "../keywords/resolve.ts";

export interface TagEdit {
  code: string;
  /** 뺀 태그 */
  removed?: true;
  /** 넣은 태그 (학생이 적은 이름) */
  added?: true;
  label?: string;
}

/** 근거 문장 없이 학생이 지정한 태그의 자리표시 문장 ID. 문장 목록에서 찾아지지 않으므로 근거로는 보이지 않는다 */
export const STUDENT_SID = "학생 지정";
/** 넣은 태그임을 표시하는 matched 값 */
export const STUDENT_MATCHED = "학생 추가";

const norm = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s+/g, "");

/** 이름 → 코드. 이미 있는 태그 이름이면 그 코드, 아니면 자유 키워드 */
export function codeForLabel(label: string, known: { code: string; label: string }[]): string {
  const n = norm(label);
  return known.find((k) => norm(k.label) === n)?.code ?? keywordCode(label.trim());
}

/** 기록 문장에서 그 말이 나오는 문장 ID (띄어쓰기·대소문자 무시). 두 글자 미만은 찾지 않는다 */
export function findEvidence(records: { sentences: { sid: string; text: string }[] }[], label: string): string[] {
  const n = norm(label);
  if (n.length < 2) return [];
  return records.flatMap((r) => r.sentences.filter((s) => norm(s.text).includes(n)).map((s) => s.sid));
}

/** 편집 목록 갱신: 같은 코드의 이전 편집은 지우고 새 것을 맨 뒤에 */
export function upsertEdit(edits: TagEdit[], edit: TagEdit | { code: string; clear: true }): TagEdit[] {
  const rest = edits.filter((e) => e.code !== edit.code);
  return "clear" in edit ? rest : [...rest, edit];
}

/**
 * 기록들(한 프로젝트)에 편집을 적용한다. 뺀 코드는 모든 기록에서 빠지고,
 * 넣은 코드는 그 말이 나오는 문장에 붙는다. 나오는 문장이 없으면 첫 기록에 '학생 지정'으로 붙는다.
 */
export function applyTagEdits<R extends { tags: Tag[]; sentences: { sid: string; text: string }[] }>(records: R[], edits: TagEdit[]): R[] {
  if (!edits.length || !records.length) return records;
  const removed = new Set(edits.filter((e) => e.removed).map((e) => e.code));
  const out = records.map((r) => ({ ...r, tags: r.tags.filter((t) => !removed.has(t.code)) }));
  for (const e of edits) {
    if (!e.added) continue;
    const label = e.label ?? e.code;
    let found = false;
    for (const r of out) {
      const sids = new Set(findEvidence([r], label));
      if (!sids.size) continue;
      found = true;
      const have = new Set(r.tags.filter((t) => t.code === e.code).map((t) => t.sid));
      r.tags = [...r.tags, ...[...sids].filter((sid) => !have.has(sid)).map((sid) => ({ code: e.code, sid, matched: STUDENT_MATCHED }))];
    }
    if (!found && !out.some((r) => r.tags.some((t) => t.code === e.code))) {
      out[0].tags = [...out[0].tags, { code: e.code, sid: STUDENT_SID, matched: STUDENT_MATCHED }];
    }
  }
  return out;
}

/** 학생 행에 개요 글이 하나라도 있나 (태그 편집만 담은 학생 행은 개요로 보지 않는다) */
export function hasOverviewText(fields: unknown): boolean {
  if (!fields || typeof fields !== "object") return false;
  return Object.values(fields as Record<string, { text?: string }>).some((f) => !!f?.text?.trim());
}

const OVERVIEW_FIELD_KEYS = ["role", "activity", "problem", "process", "result", "reflection"];

/**
 * 학생 행이 개요를 저장한 적이 있나 (D079). 학생이 6칸을 모두 비우고 저장한 것도 '저장한 개요'다 —
 * 비운 칸에 AI 글이 되살아나면 안 된다. 태그 편집만 만든 행은 fields 가 {} 라서 여기서 빠진다.
 */
export function isSavedOverview(fields: unknown): boolean {
  return !!fields && typeof fields === "object" && OVERVIEW_FIELD_KEYS.some((k) => k in (fields as object));
}

/**
 * AI 개요를 만든 뒤 바뀐 기록 수 (D085). 버전 ID 만 알아서, 고친 기록은 '새 버전 1 + 사라진 버전 1'로 보인다.
 * 둘 중 큰 쪽을 세어 고친 기록 하나가 2개로 세지지 않게 한다(추가와 삭제가 겹치면 적게 셀 수 있음).
 */
export function changedSince(refs: string[] | null | undefined, current: (string | null)[]): number {
  if (!refs) return 0;
  const before = new Set(refs);
  const now = current.filter((v): v is string => !!v);
  const nowSet = new Set(now);
  return Math.max(now.filter((v) => !before.has(v)).length, [...before].filter((v) => !nowSet.has(v)).length);
}
