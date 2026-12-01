// '기록과 닮은' 추천에 쓰는 프로젝트 문장: 연결 그래프 화면과 'AI로 다시 추천'이 같은 문장(같은 해시)을 쓰게 한 곳에 둔다 (D108)
import { isSubjectProject, type ProjectTags } from "@/lib/core/index.ts";
import type { Db } from "../auth";
import { listProjects, listRecords, toProjectTags } from "../projects";
import { projectTexts, type ProjectText } from "./similar";

/** 교과 수업 묶음(국어·수학 …)은 추천 계산에서 뺀다. 교과만 있는 학생이면 그대로 쓴다 (판단기록 D12) */
export function recommendTags(projects: { id: string; title: string }[], mineTags: ProjectTags[]): ProjectTags[] {
  const subject = new Set(projects.filter((p) => isSubjectProject(p.title)).map((p) => p.id));
  return mineTags.some((p) => !subject.has(p.id)) ? mineTags.filter((p) => !subject.has(p.id)) : mineTags;
}

export function similarTextsOf(projects: { id: string; title: string }[], forRec: ProjectTags[]): ProjectText[] {
  return projectTexts(projects.filter((p) => forRec.some((t) => t.id === p.id)), forRec);
}

export async function currentSimilarTexts(db: Db): Promise<ProjectText[]> {
  const [projects, records] = await Promise.all([listProjects(db), listRecords(db)]);
  const mine = toProjectTags(records).filter((p) => projects.some((q) => q.id === p.id));
  return similarTextsOf(projects, recommendTags(projects, mine));
}
