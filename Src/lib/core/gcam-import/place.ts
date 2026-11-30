// 거캠 가져오기 자동 저장 전 배치 (D039). 순수 함수.
// 검토 화면 없이 저장하므로, AI 가 애매하다고 한 노트(unsure)는 이렇게 둔다:
//   - 첫 후보가 이번 초안에 있는 프로젝트면 그 프로젝트에 넣는다
//   - 아니면 그대로 미분류 → 저장할 때 '일반 활동'
// 그리고 둘 다 '확인할 노트'로 남겨, 저장 뒤 학생에게 2개씩 묻는다 (설계 원칙: 빠진 것만, 한 번에 최대 2개).

export interface PlaceNote { title: string; date: string | null; unit_ids: string[] }
export interface PlaceProject { title: string; notes: PlaceNote[] }
export interface PlaceUnassigned extends PlaceNote { candidates: string[]; question: string; kind?: "school" | "unsure" }
export interface PlaceDraft<P extends PlaceProject = PlaceProject, U extends PlaceUnassigned = PlaceUnassigned> {
  projects: P[];
  unassigned: U[];
}

/** 저장 뒤 물어볼 것. 노트는 첫 칸(unit_ids[0])으로 찾는다 */
export interface AskSeed {
  unit: string;
  title: string;
  question: string;
  /** 지금 넣어 둔 곳 (프로젝트 제목 · '일반 활동') */
  placed: string;
  /** 고를 수 있는 곳 (제목). 지금 넣어 둔 곳이 맨 앞 */
  options: string[];
}

export const GENERAL = "일반 활동";
const DEFAULT_Q = "이 노트는 어느 프로젝트의 기록인가요?";

export function placeUnsure<P extends PlaceProject, U extends PlaceUnassigned>(draft: PlaceDraft<P, U>): { draft: PlaceDraft<P, U>; asks: AskSeed[] } {
  const projects = draft.projects.map((p) => ({ ...p, notes: [...p.notes] }));
  const unassigned: U[] = [];
  const asks: AskSeed[] = [];
  const same = (a: string, b: string) => a.trim() === b.trim();

  for (const n of draft.unassigned) {
    const unsure = n.kind !== "school";
    if (!unsure || !n.unit_ids.length) { unassigned.push(n); continue; }
    const first = n.candidates.find((c) => c.trim());
    const target = first ? projects.find((p) => same(p.title, first)) : undefined;
    const { candidates, question, kind, ...note } = n;
    void kind;
    if (target) target.notes.push(note as unknown as P["notes"][number]);
    else unassigned.push(n);
    const placed = target ? target.title : GENERAL;
    const options = [placed, ...candidates, GENERAL]
      .map((t) => t.trim())
      .filter((t, i, all) => t && all.indexOf(t) === i)
      .slice(0, 4);
    asks.push({ unit: n.unit_ids[0], title: n.title, question: question?.trim() || DEFAULT_Q, placed, options });
  }
  return { draft: { ...draft, projects, unassigned }, asks };
}
