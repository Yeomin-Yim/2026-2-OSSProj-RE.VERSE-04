import { redirect } from "next/navigation";
import { ProjectsView } from "@/components/projects/ProjectsView";
import { changedSince, checkProject, filterProjectRecords, groupByCode, nextQuestions } from "@/lib/core/index.ts";
import { getDisplayName, requireUser } from "@/lib/server/auth";
import { loadDictionary } from "@/lib/server/dictionary";
import { keywordCategories, matching, tagInfoFor } from "@/lib/server/keywords/meta";
import { getAiOverview, getAiOverviewRefs, getOverview, getOverviewSource, listProjects, listRecords, loadTagEdits } from "@/lib/server/projects";
import { StudentProvider } from "@/components/student/StudentData";
import { listGraphNotes } from "@/lib/server/student/notes";
import { listScraps } from "@/lib/server/student/scraps";
import { listTodos } from "@/lib/server/student/todos";

export default async function ProjectPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const { tab, record } = await searchParams;
  const { supabase } = await requireUser();

  // 서로 기다릴 필요가 없는 조회는 한꺼번에 보낸다
  const [projects, allRecords, overview, aiOverview, { dict }, userName, graphNotes, scraps, todos, cats, editsByProject, overviewSource, aiRefs] = await Promise.all([
    listProjects(supabase),
    listRecords(supabase, id),
    getOverview(supabase, id),
    getAiOverview(supabase, id),
    loadDictionary(supabase),
    getDisplayName(),
    listGraphNotes(supabase),
    listScraps(supabase),
    listTodos(supabase),
    keywordCategories(supabase),
    loadTagEdits(supabase, id),
    getOverviewSource(supabase, id),
    getAiOverviewRefs(supabase, id),
  ]);
  const tagEdits = editsByProject.get(id) ?? [];
  // AI 개요를 만든 뒤 바뀐 자료 수 — 'AI 다시 정리'를 권할지 (D085)
  const overviewChanged = aiOverview ? changedSince(aiRefs, allRecords.map((r) => r.version_id)) : 0;
  // 자체 키워드가 만들어진 프로젝트는 키워드만, 아직이면 규칙 태그를 보여 준다
  const records = filterProjectRecords(allRecords, matching());

  const project = projects.find((p) => p.id === id);
  // 지워졌거나 합쳐진 프로젝트 주소(새로고침·뒤로 가기·즐겨찾기)는 404 대신 목록의 첫 프로젝트로 (D103)
  if (!project) redirect("/projects");

  // 기록 확인 7항목과 보완 제안은 저장하지 않고 그때그때 계산한다
  const checks = checkProject({ start_date: project.start_date, end_date: project.end_date, records, overview });
  const projectTags = [...groupByCode(records.flatMap((r) => r.tags))].map(([code, sids]) => ({
    code,
    count: sids.length,
  }));
  const tagInfo = tagInfoFor(new Set([...Object.keys(dict.tags), ...records.flatMap((r) => r.tags.map((t) => t.code)), ...tagEdits.map((e) => e.code)]), dict, cats);
  // '+ 추가'에서 고를 이름: 태그 사전 + 지금까지 뽑힌 키워드 이름 (D072)
  const tagSuggestions = [...new Set([...Object.values(dict.tags).map((t) => t.label), ...cats.keys()])].slice(0, 1500);

  return (
    <StudentProvider initialScraps={scraps} initialTodos={todos}>
    <ProjectsView
      key={typeof record === "string" ? `${id}:${record}` : id}
      projects={projects}
      project={project}
      records={records}
      overview={overview}
      aiOverview={aiOverview}
      checks={checks}
      guides={nextQuestions(checks)}
      projectTags={projectTags}
      tagInfo={tagInfo}
      tagEdits={tagEdits}
      overviewSource={overviewSource}
      overviewChanged={overviewChanged}
      tagSuggestions={tagSuggestions}
      userName={userName}
      graphNotes={graphNotes}
      openRecord={typeof record === "string" ? record : undefined}
      initialTab={tab === "gnotes" || tab === "overview" || tab === "result" ? tab : "files"}
    />
    </StudentProvider>
  );
}
