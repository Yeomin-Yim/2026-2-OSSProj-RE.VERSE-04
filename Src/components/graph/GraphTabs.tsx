"use client";

// 연결 그래프의 '진로 탐색' ↔ '프로젝트 연결' 전환 (D091).
// 예전엔 탭이 링크(?view=links)라 누를 때마다 서버에서 화면 전체를 다시 받아 통째로 바뀌었다(기다림 + 번쩍임).
// 이제 두 화면을 처음에 함께 받아 두고, 탭은 보이는 쪽만 바꾼다. 안 보이는 쪽도 살아 있어서 돌아오면 보던 그대로다.
// 주소는 history.replaceState 로만 맞춘다(새로 받지 않음) — 새로고침·공유하면 그 탭으로 열린다.
import { useState } from "react";

type View = "explore" | "links";
const SUB: Record<View, string> = {
  explore: "노드를 눌러 탐색하고, 내 프로젝트에 노트를 연결해요.",
  links: "공통 태그로 계산한 프로젝트 사이의 연결이에요.",
};

export function GraphTabs({ initial, badge, explore, links }: { initial: View; badge?: React.ReactNode; explore: React.ReactNode; links: React.ReactNode }) {
  const [view, setView] = useState<View>(initial);
  // 다른 곳의 링크로 ?view= 가 바뀌어 들어오면 따른다
  const [from, setFrom] = useState(initial);
  if (from !== initial) { setFrom(initial); setView(initial); }

  function go(v: View) {
    if (v === view) return;
    setView(v);
    const u = new URL(window.location.href);
    if (v === "links") u.searchParams.set("view", "links"); else u.searchParams.delete("view");
    window.history.replaceState(window.history.state, "", u);
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="title">연결 그래프</h1>
          <p className="subtitle gtabs-sub" key={view}>{SUB[view]}</p>
        </div>
        {view === "explore" && badge}
      </div>
      <div className="gtabs" role="tablist" aria-label="그래프 종류">
        <span className="gtabs-pill" aria-hidden="true" style={{ transform: view === "links" ? "translateX(100%)" : undefined }} />
        <button type="button" role="tab" aria-selected={view === "explore"} className={view === "explore" ? "on" : ""} onClick={() => go("explore")}>진로 탐색</button>
        <button type="button" role="tab" aria-selected={view === "links"} className={view === "links" ? "on" : ""} onClick={() => go("links")}>프로젝트 연결</button>
      </div>
      <div className={"gpanel" + (view === "explore" ? " on" : "")} role="tabpanel" hidden={view !== "explore"}>{explore}</div>
      <div className={"gpanel" + (view === "links" ? " on" : "")} role="tabpanel" hidden={view !== "links"}>{links}</div>
    </>
  );
}
