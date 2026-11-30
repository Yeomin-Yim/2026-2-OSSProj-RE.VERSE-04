/**
 * 전역 검색 (wireframe 46행, 프로토타입 search()) — 순수 함수.
 * 서버에서 받은 내 데이터 색인(SearchIndex)을 브라우저에서 부분 문자열로 거른다 (D034).
 * 형태소 분석은 하지 않는다: 대소문자·공백 정도만 맞춘다.
 */

export interface SearchIndex {
  projects: { id: string; title: string; topic: string | null }[];
  records: { id: string; project_id: string; title: string; sentences: string[] }[];
  notes: { id: string; title: string; body: string }[];
}

export type SearchGroup = "프로젝트" | "자료" | "자료 내용" | "진로탐색 노트";

export interface SearchHit {
  group: SearchGroup;
  /** 결과 줄에 보일 글 (발췌면 앞뒤를 자른 문장) */
  label: string;
  /** 보조 설명 (어느 프로젝트의 무슨 자료인지) */
  sub?: string;
  href: string;
  key: string;
}

export const SEARCH_LIMIT = 12;
const GROUP_ORDER: SearchGroup[] = ["프로젝트", "자료", "자료 내용", "진로탐색 노트"];

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ");

/** 일치 위치를 가운데 두고 앞뒤를 잘라 보여 준다. 잘렸으면 … 을 붙인다. */
export function excerpt(text: string, query: string, radius = 28): string {
  const t = text.replace(/\s+/g, " ").trim();
  const q = norm(query.trim());
  const at = norm(t).indexOf(q);
  if (t.length <= radius * 2 + q.length) return t;
  if (at < 0) return t.slice(0, radius * 2) + "…";
  const from = Math.max(0, at - radius);
  const to = Math.min(t.length, at + q.length + radius);
  return (from > 0 ? "…" : "") + t.slice(from, to) + (to < t.length ? "…" : "");
}

/** 강조할 구간으로 나눈다 (화면에서 <mark> 로 감싼다) */
export function splitMatch(text: string, query: string): { text: string; hit: boolean }[] {
  const q = norm(query.trim());
  if (!q) return [{ text, hit: false }];
  const out: { text: string; hit: boolean }[] = [];
  const low = text.toLowerCase();
  let i = 0;
  while (i <= text.length) {
    const at = low.indexOf(q, i);
    if (at < 0) break;
    if (at > i) out.push({ text: text.slice(i, at), hit: false });
    out.push({ text: text.slice(at, at + q.length), hit: true });
    i = at + q.length;
  }
  if (i < text.length) out.push({ text: text.slice(i), hit: false });
  return out.length ? out : [{ text, hit: false }];
}

export function searchAll(index: SearchIndex, query: string, limit = SEARCH_LIMIT): SearchHit[] {
  const q = norm(query.trim());
  if (!q) return [];
  const has = (s: string | null | undefined) => !!s && norm(s).includes(q);
  const title = new Map(index.projects.map((p) => [p.id, p.title]));
  const hits: SearchHit[] = [];

  for (const p of index.projects) {
    if (has(p.title) || has(p.topic)) hits.push({ group: "프로젝트", label: p.title, sub: p.topic ?? undefined, href: `/projects/${p.id}`, key: "p" + p.id });
  }
  for (const r of index.records) {
    const href = `/projects/${r.project_id}?record=${r.id}`;
    const where = title.get(r.project_id);
    if (has(r.title)) {
      hits.push({ group: "자료", label: r.title, sub: where, href, key: "r" + r.id });
      continue; // 제목에서 찾았으면 같은 자료의 문장은 또 보여 주지 않는다
    }
    // 한 자료에서는 처음 일치한 문장 하나만
    const s = r.sentences.find((x) => has(x));
    if (s) hits.push({ group: "자료 내용", label: excerpt(s, query), sub: [where, r.title].filter(Boolean).join(" · "), href, key: "s" + r.id });
  }
  for (const n of index.notes) {
    if (has(n.title) || has(n.body)) {
      hits.push({ group: "진로탐색 노트", label: n.title || "제목 없음", sub: has(n.title) ? undefined : excerpt(n.body, query), href: `/graph?note=${n.id}`, key: "n" + n.id });
    }
  }

  // 그룹마다 고르게 보이도록: 그룹 순서를 지키되 한 그룹이 자리를 다 차지하지 않게 나눠 담는다
  const byGroup = GROUP_ORDER.map((g) => hits.filter((h) => h.group === g));
  const picked = new Set<SearchHit>();
  for (let round = 0; picked.size < limit && byGroup.some((l) => l.length > round); round++) {
    for (const list of byGroup) if (list[round] && picked.size < limit) picked.add(list[round]);
  }
  return GROUP_ORDER.flatMap((g) => hits.filter((h) => h.group === g && picked.has(h)));
}
