// 학생이 확인한 사실 (D073): 학생이 고친 개요 · 버린 AI 표현 · 넣고 뺀 태그를 AI 에게 줄 글로 만든다.
// AI 출력의 근거 ID 검사에 학생 글 ID(학생·role 등)도 '실제 있는 근거'로 넣는다 — 학생이 직접 쓴 말도 기록이다.

import type { TagEdit } from "./tagEdits.ts";

export const STUDENT_FIELD_PREFIX = "학생·";
export const studentSid = (key: string) => STUDENT_FIELD_PREFIX + key;
export const isStudentFieldSid = (sid: string) => sid.startsWith(STUDENT_FIELD_PREFIX);

const LABEL: Record<string, string> = { role: "역할", activity: "활동", problem: "문제", process: "과정", result: "결과", reflection: "회고" };
const MAX_REJECTED = 3;

export interface StudentField {
  text: string;
  sids?: string[];
  /** 학생이 이 항목에서 고쳐 버린 AI 표현 (최근 것부터) */
  rejected?: string[];
}

/** 저장할 학생 개요: 항목마다 AI 글과 다르게 저장하면 그 AI 글을 '버린 표현'으로 쌓는다 */
export function withRejected(
  keys: readonly string[],
  next: Record<string, string>,
  ai: Record<string, { text?: string }> | null,
  prev: Record<string, StudentField> | null,
): Record<string, StudentField> {
  return Object.fromEntries(keys.map((k) => {
    const text = (next[k] ?? "").trim();
    const aiText = ai?.[k]?.text?.trim() ?? "";
    let rejected = prev?.[k]?.rejected ?? [];
    if (aiText && text && aiText !== text && !rejected.includes(aiText)) rejected = [aiText, ...rejected].slice(0, MAX_REJECTED);
    return [k, { text, sids: [], ...(rejected.length ? { rejected } : {}) }];
  }));
}

/** AI 에게 줄 '학생이 확인한 사실' 글과, 근거로 인정할 학생 글 ID */
export function studentFactsText(
  fields: Record<string, StudentField> | null,
  edits: TagEdit[],
  labelOf: (code: string) => string,
): { text: string; known: Set<string> } {
  const known = new Set<string>();
  const lines: string[] = [];
  for (const [k, f] of Object.entries(fields ?? {})) {
    if (!f?.text?.trim()) continue;
    known.add(studentSid(k));
    lines.push(`[${studentSid(k)}] (${LABEL[k] ?? k}) ${f.text.trim()}`);
  }
  const rejected = Object.entries(fields ?? {}).flatMap(([k, f]) => (f?.rejected ?? []).map((t) => `- ${LABEL[k] ?? k}: "${t}"`));
  const added = edits.filter((e) => e.added).map((e) => e.label ?? labelOf(e.code));
  const removed = edits.filter((e) => e.removed).map((e) => labelOf(e.code));
  if (!lines.length && !rejected.length && !added.length && !removed.length) return { text: "", known };

  const parts: string[] = [];
  if (lines.length) parts.push("### 학생이 직접 쓴 개요 (확인된 사실, 가장 우선)", ...lines);
  if (rejected.length) parts.push("", "### 학생이 고쳐 버린 예전 AI 표현 (같은 말로 되돌리지 말 것)", ...rejected);
  if (added.length) parts.push("", `### 학생이 이 프로젝트의 핵심이라고 넣은 태그: ${added.join(", ")}`);
  if (removed.length) parts.push("", `### 학생이 이 프로젝트와 맞지 않는다고 뺀 태그 (중심 내용으로 쓰지 말 것): ${removed.join(", ")}`);
  return { text: parts.join("\n"), known };
}

/**
 * AI 개요의 학생 글 인용 바로잡기 (D081):
 * - 항목마다 학생 글 ID 는 그 항목 것(학생·role 은 역할에만)만 인정한다.
 * - 근거가 학생 글뿐이면 AI 글 대신 학생 글을 그대로 둔다 — 기록 근거 없이 덧붙인 말은 버린다.
 */
export function enforceStudentCitations<K extends string>(
  fields: Record<K, { text: string; sids: string[] }>,
  student: Record<string, StudentField> | null,
): { fields: Record<K, { text: string; sids: string[] }>; problems: string[] } {
  const problems: string[] = [];
  const out = {} as Record<K, { text: string; sids: string[] }>;
  for (const key of Object.keys(fields) as K[]) {
    const f = fields[key];
    const sids = f.sids.filter((sid) => !isStudentFieldSid(sid) || sid === studentSid(key));
    if (sids.length !== f.sids.length) problems.push(`${key}: 다른 항목의 학생 글 근거를 뺌`);
    const recordSids = sids.filter((sid) => !isStudentFieldSid(sid));
    const own = student?.[key]?.text?.trim() ?? "";
    if (f.text.trim() && !recordSids.length) {
      if (own && sids.length) {
        if (f.text.trim() !== own) problems.push(`${key}: 학생 글만 근거라 학생 글 그대로`);
        out[key] = { text: own, sids: [studentSid(key)] };
      } else {
        problems.push(`${key}: 근거가 없어 비움`);
        out[key] = { text: "", sids: [] };
      }
    } else {
      out[key] = { text: f.text, sids };
    }
  }
  return { fields: out, problems };
}
