"use client";
// '프로젝트 관리' 머리 (판단기록 D032): projects 레이아웃에 있어서 프로젝트끼리 이동해도 다시 그려지지 않는다.
import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ImportModal } from "@/components/gcam-import/ImportModal";
import { Icon } from "@/components/ui/Icon";

export function ProjectsHead({ projects }: { projects: { id: string; title: string }[] }) {
  const [importing, setImporting] = useState(false);
  // 진행 칩에서 왔으면(?import=open) 가져오기 창을 바로 연다. 창은 진행 중인 가져오기를 이어서 보여 준다 (D038)
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const wantOpen = params.get("import") === "open";
  useEffect(() => {
    if (!wantOpen) return;
    setImporting(true);
    router.replace(path, { scroll: false });
  }, [wantOpen, path, router]);
  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="title">프로젝트 관리</h1>
          <p className="subtitle">프로젝트를 고르고 기록을 모아요.</p>
        </div>
        {/* 프로젝트가 없을 때는 본문(EmptyProjects)에 큰 가져오기 버튼이 있다 */}
        {projects.length > 0 && (
          <button className="btn" onClick={() => setImporting(true)}>
            <Icon name="upload" /> 거캠 회고록 가져오기
          </button>
        )}
      </div>
      {importing && <ImportModal myProjects={projects} onClose={() => setImporting(false)} />}
    </>
  );
}
