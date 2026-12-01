"use client";

// 거캠 가져오기 진행 칩 (D038). 클래스는 imp-float (.imp-chip 은 예전 검토 화면 이름과 겹쳤다): 앱 어디에 있든 오른쪽 아래에 "회고록 읽는 중 · 24/60쪽" → "다 읽었어요 · 확인하기".
// 읽기·묶기는 서버가 백그라운드로 한다. 칩은 4초마다 상태만 묻고(pollImport), 서버 일꾼이 멈춰 있으면 그 요청이 다시 돌린다.
// 숫자는 서버가 저장한 pages_done / page_count 만 보여 준다 (지어내지 않는다).

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { pollImport } from "@/app/(app)/projects/importActions";
import type { ImportBrief } from "@/lib/server/gcam-import/import";
import { Icon } from "@/components/ui/Icon";

const EVENT = "rc-import";
const POLL_MS = 4000;

/** 가져오기 창이 시작·진행·저장을 알린다. null = 저장해서 끝남 */
export function announceImport(brief: ImportBrief | null) {
  window.dispatchEvent(new CustomEvent<ImportBrief | null>(EVENT, { detail: brief }));
}

export function ImportChip({ initial }: { initial: ImportBrief | null }) {
  const [brief, setBrief] = useState<ImportBrief | null>(initial);
  const [justDone, setJustDone] = useState(false);
  const prev = useRef(initial?.status);

  // 가져오기 창에서 온 소식
  useEffect(() => {
    const on = (e: Event) => setBrief((e as CustomEvent<ImportBrief | null>).detail);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);

  // 서버가 아직 일하는 중이면(읽기·묶기·저장) 4초마다 확인. 탭이 안 보일 때는 쉰다
  const id = brief?.id;
  const working = !!brief && !brief.failure && (brief.status === "reading" || brief.status === "saving" || (brief.status === "ready" && brief.auto === true));
  useEffect(() => {
    if (!id || !working) return;
    let stop = false;
    const tick = async () => {
      if (stop || document.hidden) return;
      try {
        const r = await pollImport(id);
        if (!stop && r.ok) setBrief(r.import);
      } catch { /* 다음 확인에서 다시 */ }
    };
    void tick();
    const t = setInterval(tick, POLL_MS);
    const vis = () => { if (!document.hidden) void tick(); };
    document.addEventListener("visibilitychange", vis);
    return () => { stop = true; clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, [id, working]);

  // 끝난 순간을 표시 (살짝 튀는 모션 한 번) · 목록에 새 프로젝트가 보이게 새로 고침
  const router = useRouter();
  useEffect(() => {
    if (prev.current && prev.current !== "saved" && brief?.status === "saved") { setJustDone(true); router.refresh(); }
    prev.current = brief?.status;
  }, [brief?.status, router]);

  if (!brief) return null;
  const result = brief.result;
  if (brief.status === "saved" && (!result || result.seen || result.undone)) return null;

  // 다 정리해서 저장함 (D039)
  if (brief.status === "saved" && result) {
    const n = result.created + result.updated;
    const asks = result.asks.filter((a) => !a.answered).length;
    return (
      <Link href="/projects?import=open" className={"imp-float ready" + (justDone ? " pop" : "")} role="status" aria-live="polite">
        <span className="imp-float-ico"><Icon name="check" /></span>
        <span className="imp-float-t"><b>{n ? `노트 ${n}개를 정리했어요` : "회고록을 확인했어요"}</b><small>{asks ? `확인할 노트 ${asks}개 · 보기` : "어디에 들어갔는지 보기"}</small></span>
        <Icon name="chevR" />
      </Link>
    );
  }
  // 예전에 읽어 두고 저장하지 않은 것
  if (brief.status === "ready" && !brief.auto) {
    return (
      <Link href="/projects?import=open" className="imp-float" role="status">
        <span className="imp-float-ico"><Icon name="file" /></span>
        <span className="imp-float-t"><b>읽어 둔 회고록이 있어요</b><small>저장할지 버릴지 골라 주세요</small></span>
        <Icon name="chevR" />
      </Link>
    );
  }

  // 읽다가 실패해 멈춤 (D133): 계속 도는 표시 대신, 눌러서 안내를 보게 한다
  if (brief.status === "reading" && brief.failure) {
    return (
      <Link href="/projects?import=open" className="imp-float" role="status" aria-live="polite">
        <span className="imp-float-ico"><Icon name="file" /></span>
        <span className="imp-float-t"><b>회고록 가져오기가 멈췄어요</b><small>{brief.failure.missing ? "눌러서 PDF를 다시 올려 주세요" : "눌러서 다시 시도할 수 있어요"}</small></span>
        <Icon name="chevR" />
      </Link>
    );
  }

  const total = brief.page_count;
  const done = Math.min(brief.pages_done, total ?? brief.pages_done);
  const saving = brief.status !== "reading";
  const grouping = !saving && total !== null && done >= total;
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <Link href="/projects?import=open" className="imp-float" role="status" aria-live="polite" title="진행 상황 보기">
      <span className="imp-float-ico spin" aria-hidden="true" />
      <span className="imp-float-t">
        <b>{saving ? "프로젝트에 정리하는 중" : grouping ? "프로젝트로 묶는 중" : "회고록 읽는 중"}</b>
        <small>{saving || grouping ? "거의 다 됐어요" : total ? `${done} / ${total}쪽` : "쪽수 확인 중"} · 다른 거 해도 돼요</small>
      </span>
      <span className="imp-float-bar" aria-hidden="true"><i style={{ width: `${saving || grouping ? 100 : pct}%` }} className={saving || grouping ? "indet" : ""} /></span>
    </Link>
  );
}
