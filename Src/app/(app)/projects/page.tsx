import { redirect } from "next/navigation";
import { EmptyProjects } from "@/components/projects/EmptyProjects";
import { requireUser } from "@/lib/server/auth";
import { listProjects } from "@/lib/server/projects";
import { orderProjects } from "@/lib/core/index.ts";

/** 프로젝트가 있으면 가장 최근의 팀·개인주제 프로젝트로 (과목 '국어'가 먼저 열리지 않게), 없으면 안내 화면 */
export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { supabase } = await requireUser();
  const projects = await listProjects(supabase);
  const { main, other } = orderProjects(projects);
  const first = main[0] ?? other[0];
  // 진행 칩에서 온 ?import=open 은 그대로 넘긴다 (가져오기 창을 열기 위해, D038)
  const { import: imp } = await searchParams;
  if (first) redirect(`/projects/${first.id}${imp === "open" ? "?import=open" : ""}`);
  return <EmptyProjects />;
}
