import { hash } from "../text.ts";

export type RefreshRecord = { id: string; title: string; version_id: string | null; sentences: { hash: string }[] };

export function projectSnapshot(project: { title: string; topic: string | null }, records: RefreshRecord[]) {
  return { title: project.title, topic: project.topic,
    records: records.map((r) => ({ id: r.id, title: r.title, version_id: r.version_id })).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) };
  // ↑ localeCompare 대신 코드 단위 비교: DB(kw_commit_project)는 uuid 를 바이트 순으로 정렬해 jsonb 를 비교한다 (D059)
}

export function keywordFingerprint(project: { title: string; topic: string | null }, records: RefreshRecord[], versions: string[]): string {
  return hash(JSON.stringify([versions, projectSnapshot(project, records),
    records.flatMap((r) => r.sentences.map((s) => s.hash)).sort()]));
}

/** An empty project only needs a cleanup run if it had previously been processed. */
export function needsKeywordRefresh(recordCount: number, current: string, latestSuccess?: string): boolean {
  return (recordCount > 0 || latestSuccess !== undefined) && latestSuccess !== current;
}

export function sameRecordVersionRefs(saved: string[], current: string[]): boolean {
  if (saved.length !== current.length) return false;
  const a = [...saved].sort();
  const b = [...current].sort();
  return a.every((id, i) => id === b[i]);
}
