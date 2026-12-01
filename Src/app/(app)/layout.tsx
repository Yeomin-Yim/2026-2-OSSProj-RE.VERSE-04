import { cookies } from "next/headers";
import { AppIntro } from "@/components/shell/AppIntro";
import { INTRO_COOKIE } from "@/lib/core/intro";
import { Sidebar } from "@/components/shell/Sidebar";
import { Topbar } from "@/components/shell/Topbar";
import { ToastProvider } from "@/components/ui/Toast";
import { getDisplayName, requireUser } from "@/lib/server/auth";
import { listProjects } from "@/lib/server/projects";
import { activeImports } from "@/lib/server/gcam-import/import";
import { ImportChip } from "@/components/gcam-import/ImportChip";
import { AssistantDock } from "@/components/assistant/AssistantDock";

/** 로그인 뒤 화면의 공통 틀: 왼쪽 메뉴 + 위쪽 바 (프로토타입의 .app 구조) */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { supabase } = await requireUser();
  const [userName, projects, cookieStore, importing] = await Promise.all([
    getDisplayName(), listProjects(supabase), cookies(),
    activeImports(supabase).catch(() => []), // 못 읽어도 화면은 그린다 (D137: 안 본 회고록 전부)
  ]);
  const introSeen = cookieStore.get(INTRO_COOKIE)?.value === "1";

  return (
    <ToastProvider>
      {/* 처음 들어올 때 로고 인트로 (D027). 열려 있던 중(새로고침)이면 재생하지 않고 '봤음' 연장만 (D088) */}
      <AppIntro play={!introSeen} />
      <div className="app">
        <Sidebar />
        <div className="main">
          <Topbar userName={userName} projects={projects.map(({ id, title, topic }) => ({ id, title, topic }))} />
          <main>{children}</main>
        </div>
      </div>
      {/* 거캠 가져오기 진행 칩: 서버가 백그라운드로 읽는 동안 어디서나 보인다 (D038) */}
      <ImportChip initial={importing} />
      {/* 마스코트 채팅 (베타, D113) */}
      <AssistantDock />
    </ToastProvider>
  );
}
