"use client";

// 거캠 가져오기 진행 칩 (D038 → D137). 클래스는 imp-float: 앱 어디에 있든 오른쪽 아래.
// 아직 결과를 안 본 회고록 '전부'를 본다 (여러 개를 한꺼번에 올려도 무엇이 끝났는지 보이게).
// 읽기·묶기는 서버가 백그라운드로 한다. 칩은 4초마다 상태만 묻고(pollImports), 멈춘 일꾼은 그 요청이 다시 돌린다.
// 숫자는 서버가 저장한 pages_done / page_count 만 보여 준다 (지어내지 않는다). 막대는 단계 n/4 (importStage).

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { pollImports } from "@/app/(app)/projects/importActions";
import type { ImportBrief } from "@/lib/server/gcam-import/import";
import { importShortName, importStage } from "@/lib/core/index.ts";
import { Icon } from "@/components/ui/Icon";

const EVENT = "rc-import";
const POLL_MS = 4000;

/** 가져오기 창이 시작·진행·저장을 알린다. 칩은 받으면 바로 서버에 다시 묻는다. null = 결과를 봐서 끝남 */
export function announceImport(brief: ImportBrief | null) {
  window.dispatchEvent(new CustomEvent<ImportBrief | null>(EVENT, { detail: brief }));
}

const isWorking = (b: ImportBrief) => !b.failure && (b.status === "reading" || b.status === "saving" || (b.status === "ready" && b.auto === true));

export function ImportChip({ initial }: { initial: ImportBrief[] }) {
  const [list, setList] = useState<ImportBrief[]>(initial);
  const [justDone, setJustDone] = useState<string | null>(null);
  const prevStatus = useRef(new Map(initial.map((b) => [b.id, b.status])));
  const router = useRouter();

  const refresh = useCallback(async () => {
    try {
      const r = await pollImports();
      if (r.ok) setList(r.imports);
    } catch { /* 다음 확인에서 다시 */ }
  }, []);

  // 가져오기 창에서 온 소식: 새로 시작했거나 저장·확인했으면 바로 다시 묻는다
  useEffect(() => {
    const on = (e: Event) => {
      const b = (e as CustomEvent<ImportBrief | null>).detail;
      if (b) setList((now) => (now.some((x) => x.id === b.id) ? now.map((x) => (x.id === b.id ? b : x)) : [...now, b]));
      void refresh();
    };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [refresh]);

  // 하나라도 서버가 일하는 중이면 4초마다 확인. 탭이 안 보일 때는 쉰다
  const working = list.some(isWorking);
  useEffect(() => {
    if (!working) return;
    let stop = false;
    const tick = () => { if (!stop && !document.hidden) void refresh(); };
    const t = setInterval(tick, POLL_MS);
    const vis = () => { if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", vis);
    return () => { stop = true; clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, [working, refresh]);

  // 방금 끝난 회고록: 이름을 알려 주고(살짝 튀는 모션) 목록에 새 프로젝트가 보이게 새로 고침
  useEffect(() => {
    let finished: string | null = null;
    for (const b of list) {
      const before = prevStatus.current.get(b.id);
      if (before && before !== "saved" && b.status === "saved") finished = b.file_name;
    }
    prevStatus.current = new Map(list.map((b) => [b.id, b.status]));
    if (finished) { setJustDone(finished); router.refresh(); }
  }, [list, router]);

  if (!list.length) return null;

  // 예전에 읽어 두고 저장하지 않은 것
  const legacy = list.find((b) => b.status === "ready" && !b.auto);
  const failed = list.filter((b) => b.status === "reading" && b.failure);
  const saved = list.filter((b) => b.status === "saved" && b.result);
  const total = list.length;

  if (working) {
    const stages = list.map((b) => importStage(b));
    const pct = Math.round(stages.reduce((s, x) => s + x.pct, 0) / total);
    const current = list.find(isWorking)!;
    const st = importStage(current);
    const title = total > 1 ? `회고록 ${saved.length} / ${total}개 정리됨` : `${st.step}/4 ${st.label}`;
    const sub = justDone
      ? `${importShortName(justDone)} 완료됐어요 · 나머지도 정리하는 중`
      : total > 1 ? `${importShortName(current.file_name)} · ${st.step}/4 ${st.label}${st.detail ? ` · ${st.detail}` : ""}` : `${st.detail || "다른 거 해도 돼요"}`;
    return (
      <Link href="/projects?import=open" className={"imp-float" + (justDone ? " pop" : "")} role="status" aria-live="polite" title="진행 상황 보기">
        <span className="imp-float-ico spin" aria-hidden="true" />
        <span className="imp-float-t"><b>{title}</b><small>{sub}</small></span>
        <span className="imp-float-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
      </Link>
    );
  }

  // 읽다가 실패해 멈춤 (D133): 계속 도는 표시 대신, 눌러서 안내를 보게 한다
  if (failed.length) {
    return (
      <Link href="/projects?import=open" className="imp-float" role="status" aria-live="polite">
        <span className="imp-float-ico"><Icon name="file" /></span>
        <span className="imp-float-t"><b>{failed.length > 1 ? `회고록 ${failed.length}개 가져오기가 멈췄어요` : `${importShortName(failed[0].file_name)} 가져오기가 멈췄어요`}</b><small>{failed[0].failure?.missing ? "눌러서 PDF를 다시 올려 주세요" : "눌러서 다시 시도할 수 있어요"}</small></span>
        <Icon name="chevR" />
      </Link>
    );
  }

  if (legacy && !saved.length) {
    return (
      <Link href="/projects?import=open" className="imp-float" role="status">
        <span className="imp-float-ico"><Icon name="file" /></span>
        <span className="imp-float-t"><b>읽어 둔 회고록이 있어요</b><small>저장할지 버릴지 골라 주세요</small></span>
        <Icon name="chevR" />
      </Link>
    );
  }

  if (!saved.length) return null;
  // 다 정리해서 저장함 (D039): 결과를 볼 때까지 남는다
  const asks = saved.reduce((s, b) => s + (b.result?.asks.filter((a) => !a.answered).length ?? 0), 0);
  const one = saved.length === 1 ? saved[0] : null;
  const notes = one?.result ? one.result.created + one.result.updated : 0;
  return (
    <Link href="/projects?import=open" className={"imp-float ready" + (justDone ? " pop" : "")} role="status" aria-live="polite">
      <span className="imp-float-ico"><Icon name="check" /></span>
      <span className="imp-float-t">
        <b>{one ? `${importShortName(one.file_name)} 정리 완료` : `회고록 ${saved.length}개 정리 완료`}</b>
        <small>{asks ? `확인할 노트 ${asks}개 · 보기` : one ? (notes ? `노트 ${notes}개 · 어디에 들어갔는지 보기` : "어디에 들어갔는지 보기") : "눌러서 결과 확인하기"}</small>
      </span>
      <Icon name="chevR" />
    </Link>
  );
}
