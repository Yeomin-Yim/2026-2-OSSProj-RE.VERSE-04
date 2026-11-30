/** Read-only, recommendation-neutral view of current student evidence. */
export interface StudentEvidenceTag {
  projectId: string;
  recordId: string;
  recordVersionId: string;
  sentenceId: string;
  code: string;
  original: string;
  canonical: string;
  keywordId: number | null;
  category: "topic" | "activity" | "tech" | "output" | null;
  source: "rule" | "ai" | "student";
  /** Existing tags cannot reliably distinguish completed, planned and mentioned activity. */
  execution: "unverified";
  actor: "unknown";
}

export function buildStudentEvidence(
  records: { id: string; project_id: string; version_id: string | null }[],
  rows: { record_version_id: string; source: string; tags: { code: string; sid?: string; matched?: string; removed?: boolean }[] }[],
  dictionary: { id: number; canonical: string; category: StudentEvidenceTag["category"] }[],
): StudentEvidenceTag[] {
  const byVersion = new Map(records.filter((r) => r.version_id).map((r) => [r.version_id!, r]));
  const byName = new Map(dictionary.map((k) => [k.canonical, k]));
  const out: StudentEvidenceTag[] = [];
  for (const row of rows) {
    const record = byVersion.get(row.record_version_id);
    if (!record || !["rule", "ai", "student"].includes(row.source)) continue;
    for (const tag of row.tags) {
      if (tag.removed || !tag.code?.startsWith("K:") || !tag.sid) continue;
      const canonical = tag.code.slice(2);
      const keyword = byName.get(canonical);
      out.push({ projectId: record.project_id, recordId: record.id, recordVersionId: row.record_version_id,
        sentenceId: tag.sid, code: tag.code, original: tag.matched ?? canonical, canonical,
        keywordId: keyword?.id ?? null, category: keyword?.category ?? null,
        source: row.source as StudentEvidenceTag["source"], execution: "unverified", actor: "unknown" });
    }
  }
  return out;
}
