import { Suspense } from "react";
import { ProjectsHead } from "@/components/projects/ProjectsHead";
import { LoadingScene } from "@/components/ui/Skeleton";
import { MascotHost } from "@/components/ui/Mascot";
import { requireUser } from "@/lib/server/auth";
import { listProjects } from "@/lib/server/projects";

/**
 * 프로젝트 화면의 공통 틀: 머리는 여기 두어 /projects/[id] 사이를 오가도 그대로 있다 (D032)
 *
 * 로딩 경계 (D036): loading.tsx 대신 여기의 Suspense 하나.
 *   - 다른 탭에서 들어오면 경계가 새로 생기므로 내용 자리에 로딩 장면이 뜬다.
 *   - 프로젝트 A → B 이동에서는 이 레이아웃이 그대로라 경계도 그대로고, 화면 전환 중에는
 *     이미 내용을 보여 준 경계를 장면으로 되돌리지 않는다 → A 가 B 준비될 때까지 남아 있다가 바뀐다.
 *   loading.tsx 를 다시 만들면 [id] 마다 경계가 새로 생겨 A → B 에도 장면이 뜬다.
 *
 * 이 레이아웃은 아무것도 기다리지 않는다 (D089). 예전엔 프로젝트 목록을 다 읽은 '뒤에야' 아래 Suspense(로딩 장면)를 그려서,
 * 목록 읽기가 느린 때엔 다른 탭에서 넘어와도 로딩 장면 없이 이전 화면에 멈춰 있었다. 목록은 약속(Promise)으로 머리에 넘긴다.
 */
export default function ProjectsLayout({ children }: { children: React.ReactNode }) {
  // 공통 레이아웃과 같은 요청 안에서는 한 번만 읽는다(cache)
  const projects = requireUser().then(({ supabase }) => listProjects(supabase)).then((list) => list.map(({ id, title }) => ({ id, title })));
  return (
    // 마스코트 그림은 이 틀에서 한 번만 만들어 프로젝트를 옮겨도 다시 그려지지 않게 (D087)
    <MascotHost>
    <div className="page">
      <ProjectsHead projects={projects} />
      <Suspense fallback={<LoadingScene kind="projects" message="프로젝트 기록을 모으고 있어요" sub="내 프로젝트와 자료를 정리해서 보여 드릴게요." />}>
        {children}
      </Suspense>
    </div>
    </MascotHost>
  );
}
