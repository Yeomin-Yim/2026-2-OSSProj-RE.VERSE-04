import { cookies } from "next/headers";
import { AppIntro } from "@/components/shell/AppIntro";
import { INTRO_COOKIE } from "@/lib/core/intro";
import { Sidebar } from "@/components/shell/Sidebar";
import { Topbar } from "@/components/shell/Topbar";
import { ToastProvider } from "@/components/ui/Toast";
import { getDisplayName, requireUser } from "@/lib/server/auth";
import { listProjects } from "@/lib/server/projects";

/** 로그인 뒤 화면의 공통 틀: 왼쪽 메뉴 + 위쪽 바 (프로토타입의 .app 구조) */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { supabase } = await requireUser();
  const [userName, projects, cookieStore] = await Promise.all([getDisplayName(), listProjects(supabase), cookies()]);
  const introSeen = cookieStore.get(INTRO_COOKIE)?.value === "1";

  return (
    <ToastProvider>
      {/* 처음 들어올 때 로고 인트로 (D027). 이번 브라우저 세션에서 이미 봤으면 그리지 않는다 (D030) */}
      {!introSeen && <AppIntro />}
      <div className="app">
        <Sidebar />
        <div className="main">
          <Topbar userName={userName} projects={projects.map(({ id, title, topic }) => ({ id, title, topic }))} />
          <main>{children}</main>
        </div>
      </div>
    </ToastProvider>
  );
}
