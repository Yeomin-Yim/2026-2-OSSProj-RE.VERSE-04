import { ProjectsHead } from "@/components/projects/ProjectsHead";
import { requireUser } from "@/lib/server/auth";
import { listProjects } from "@/lib/server/projects";

/** 프로젝트 화면의 공통 틀: 머리는 여기 두어 /projects/[id] 사이를 오가도 그대로 있다 (D032) */
export default async function ProjectsLayout({ children }: { children: React.ReactNode }) {
  const { supabase } = await requireUser();
  const projects = await listProjects(supabase); // 공통 레이아웃과 같은 요청 안에서는 한 번만 읽는다(cache)
  return (
    <div className="page">
      <ProjectsHead projects={projects.map(({ id, title }) => ({ id, title }))} />
      {children}
    </div>
  );
}
