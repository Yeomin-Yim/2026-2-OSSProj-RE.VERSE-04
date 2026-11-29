"use client";

// 거캠 가져오기 진행 칩 (D038). 클래스는 imp-float — DraftEditor 의 .imp-chip(과목 칩)과 겹치지 않게: 앱 어디에 있든 오른쪽 아래에 "회고록 읽는 중 · 24/60쪽" → "다 읽었어요 · 확인하기".
// 읽기·묶기는 서버가 백그라운드로 한다. 칩은 4초마다 상태만 묻고(pollImport), 서버 일꾼이 멈춰 있으면 그 요청이 다시 돌린다.
// 숫자는 서버가 저장한 pages_done / page_count 만 보여 준다 (지어내지 않는다).

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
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

  // 읽는 중이면 4초마다 확인. 탭이 안 보일 때는 쉰다
  const id = brief?.id;
  const reading = brief?.status === "reading";
  useEffect(() => {
    if (!id || !reading) return;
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
  }, [id, reading]);

  // 읽기 → 다 읽음으로 바뀐 순간을 표시 (살짝 튀는 모션 한 번)
  useEffect(() => {
    if (prev.current === "reading" && brief?.status === "ready") setJustDone(true);
    prev.current = brief?.status;
  }, [brief?.status]);

  if (!brief || (brief.status !== "reading" && brief.status !== "ready")) return null;

  const total = brief.page_count;
  const done = Math.min(brief.pages_done, total ?? brief.pages_done);
  const grouping = brief.status === "reading" && total !== null && done >= total;
  const pct = brief.status === "ready" ? 100 : total ? Math.round((done / total) * 100) : 0;

  if (brief.status === "ready") {
    return (
      <Link href="/projects?import=open" className={"imp-float ready" + (justDone ? " pop" : "")} role="status" aria-live="polite">
        <span className="imp-float-ico"><Icon name="check" /></span>
        <span className="imp-float-t"><b>회고록을 다 읽었어요</b><small>확인하고 저장하기</small></span>
        <Icon name="chevR" />
      </Link>
    );
  }
  return (
    <Link href="/projects?import=open" className="imp-float" role="status" aria-live="polite" title="진행 상황 보기">
      <span className="imp-float-ico spin" aria-hidden="true" />
      <span className="imp-float-t">
        <b>{grouping ? "프로젝트로 묶는 중" : "회고록 읽는 중"}</b>
        <small>{grouping ? "거의 다 됐어요 · 1분 안쪽" : total ? `${done} / ${total}쪽` : "쪽수 확인 중"} · 다른 거 해도 돼요</small>
      </span>
      <span className="imp-float-bar" aria-hidden="true"><i style={{ width: `${grouping ? 100 : pct}%` }} className={grouping ? "indet" : ""} /></span>
    </Link>
  );
}
