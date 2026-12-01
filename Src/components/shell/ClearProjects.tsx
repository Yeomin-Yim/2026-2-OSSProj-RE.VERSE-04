"use client";

// 테스트용 전체 비우기 (D136, 임시). 사이드바 맨 아래에 아주 작고 흐리게. 누르면 한 번 더 묻는다.
// 시연·정식 배포 전에는 Sidebar.tsx 에서 <ClearProjects /> 한 줄을 빼면 된다.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { clearMyProjects } from "@/app/(app)/projects/actions";
import { announceImport } from "@/components/gcam-import/ImportChip";

export function ClearProjects() {
  const [ask, setAsk] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  if (!ask) return <button type="button" className="clear-link" onClick={() => { setMsg(null); setAsk(true); }}>{msg ?? "비우기"}</button>;
  const run = () => start(async () => {
    const r = await clearMyProjects();
    if (!r.ok) { setMsg(r.message); return; }
    try { sessionStorage.removeItem("reverse.gcam-import-batch-v1"); } catch { /* no-op */ }
    announceImport(null);
    setAsk(false);
    setMsg(r.message);
    router.refresh();
  });
  return (
    <div className="leave-ask" role="alertdialog" aria-label="프로젝트 전체 비우기">
      {msg && <p className="leave-err" role="alert">{msg}</p>}
      <p>내 프로젝트·노트·회고록 가져오기·올린 파일을 <b>모두</b> 지워요. 되돌릴 수 없어요. (테스트용)</p>
      <div>
        <button type="button" onClick={() => setAsk(false)} disabled={pending}>취소</button>
        <button type="button" className="danger" onClick={run} disabled={pending}>{pending ? "지우는 중…" : "전부 비우기"}</button>
      </div>
    </div>
  );
}
