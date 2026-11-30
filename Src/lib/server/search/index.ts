import type { Db } from "../auth";
import type { SearchIndex } from "@/lib/core/search.ts";

/**
 * 전역 검색용 색인: 내 프로젝트·자료 제목·자료 현재 버전 문장·연결 노트 (D034).
 * 로그인한 사용자 클라이언트(RLS)로 읽으므로 남의 데이터는 들어오지 않는다.
 */
export async function loadSearchIndex(db: Db): Promise<SearchIndex> {
  const [projects, records, notes] = await Promise.all([
    db.from("projects").select("id, title, topic").order("created_at", { ascending: false }),
    db.from("records").select("id, project_id, title, current_version, record_versions ( version, sentences )").order("recorded_at", { ascending: false }),
    db.from("graph_notes").select("id, title, body").order("updated_at", { ascending: false }),
  ]);
  for (const r of [projects, records, notes]) if (r.error) throw new Error(r.error.message);

  return {
    projects: projects.data ?? [],
    records: (records.data ?? []).map((r) => {
      const cur = (r.record_versions as { version: number; sentences: { text?: string }[] | null }[]).find((v) => v.version === r.current_version);
      return {
        id: r.id,
        project_id: r.project_id,
        title: r.title,
        sentences: (cur?.sentences ?? []).map((s) => s.text ?? "").filter(Boolean),
      };
    }),
    notes: notes.data ?? [],
  };
}
