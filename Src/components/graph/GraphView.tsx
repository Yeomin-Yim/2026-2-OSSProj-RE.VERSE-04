"use client";

// 연결 그래프 (프로토타입 "나의 배움 정리"의 그래프 + 오른쪽 패널 구성)
//   왼쪽: 프로젝트 = 점, 서버가 계산한 연결 = 선 (굵기 = 유사도)
//   오른쪽: 선택한 프로젝트 / 연결의 정보
// 점수·공통 태그·기준값은 서버(analysis_runs)가 계산한 값을 그대로 쓴다. 화면에서 만들지 않는다.
// 그림은 옵시디언 그래프 뷰처럼 캔버스 + 물리 시뮬레이션으로 (ObsidianGraph, D090). 외부 그래프 라이브러리는 쓰지 않는다.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { Fold } from "@/components/ui/Fold";
import { Mascot } from "@/components/ui/Mascot";
import { useGraphTabs } from "./GraphTabs";
import { GraphHint, LockButton, useGraphControl, ZoomControls } from "./GraphControls";
import { STATUS_LABEL, ym } from "@/components/projects/format";
import type { TagInfo } from "@/components/projects/types";
import { ObsidianGraph, type OGHandle, type OGLink, type OGNode } from "./ObsidianGraph";
import styles from "./GraphView.module.css";

export interface GraphProject {
  id: string;
  title: string;
  topic: string | null;
  status: "active" | "done";
  start_date: string | null;
  end_date: string | null;
  record_count: number;
}

export interface GraphRelation {
  a: string;
  b: string;
  score: number;
  shared: string[];
}

interface Props {
  projects: GraphProject[];
  relations: GraphRelation[];
  threshold: number;
  tagInfo: TagInfo;
}

type Selection = { type: "node"; id: string } | { type: "edge"; key: string } | { type: "group"; key: string; ids: string[] } | null;

const edgeKey = (r: { a: string; b: string }) => r.a + "|" + r.b;
const short = (s: string, n = 11) => (s.length > n ? s.slice(0, n) + "…" : s);
const fmt = (score: number) => score.toFixed(2);

export function GraphView({ projects, relations, threshold, tagInfo }: Props) {
  const graph = useRef<OGHandle>(null);
  const control = useGraphControl();
  const [sel, setSel] = useState<Selection>(null);
  const [showWeak, setShowWeak] = useState(false);

  // ───── 데이터 정리: 지금 있는 프로젝트 사이의 연결만 쓴다 (삭제된 프로젝트의 옛 계산 결과 제외)
  const byId = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const valid = useMemo(
    () => relations.filter((r) => byId.has(r.a) && byId.has(r.b)).sort((x, y) => y.score - x.score),
    [relations, byId],
  );
  const strong = useMemo(() => valid.filter((r) => r.score >= threshold), [valid, threshold]);
  const visible = showWeak ? valid : strong;
  const edgeByKey = useMemo(() => new Map(valid.map((r) => [edgeKey(r), r])), [valid]);
  const maxScore = strong[0]?.score ?? threshold;

  /** 프로젝트별 연결 (보이는 선 기준) */
  const neighbors = useMemo(() => {
    const m = new Map<string, GraphRelation[]>();
    for (const r of visible) {
      m.set(r.a, [...(m.get(r.a) ?? []), r]);
      m.set(r.b, [...(m.get(r.b) ?? []), r]);
    }
    return m;
  }, [visible]);
  const strongDegree = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of strong) { m.set(r.a, (m.get(r.a) ?? 0) + 1); m.set(r.b, (m.get(r.b) ?? 0) + 1); }
    return m;
  }, [strong]);
  const isolated = projects.filter((p) => !strongDegree.get(p.id));

  // ───── 경험의 줄기 (D093): 기준 이상 연결로 이어진 무리. 이름 = 무리 안 연결에서 많이 겹친 키워드 2개
  const groups = useMemo(() => {
    const parent = new Map<string, string>();
    const find = (x: string): string => { const p = parent.get(x) ?? x; if (p === x) return x; const r = find(p); parent.set(x, r); return r; };
    for (const r of strong) parent.set(find(r.a), find(r.b));
    const byRoot = new Map<string, string[]>();
    for (const p of projects) { if (!strongDegree.get(p.id)) continue; const k = find(p.id); byRoot.set(k, [...(byRoot.get(k) ?? []), p.id]); }
    return [...byRoot.values()].filter((m) => m.length >= 2).map((members) => {
      const inside = strong.filter((r) => members.includes(r.a) && members.includes(r.b));
      const w = new Map<string, number>();
      // shared 는 무게가 큰 태그부터 — 앞쪽일수록, 유사도가 높을수록 크게
      for (const r of inside) r.shared.forEach((c, i) => { if (tagInfo[c]?.label) w.set(c, (w.get(c) ?? 0) + r.score / (i + 1)); });
      const tags = [...w].sort((x, y) => y[1] - x[1]).slice(0, 6).map(([code]) => ({ code, label: tagInfo[code]!.label }));
      const deg = (id: string) => inside.filter((r) => r.a === id || r.b === id).length;
      const sorted = [...members].sort((x, y) => deg(y) - deg(x));
      const hub = sorted[0];
      const name = tags.length ? tags.slice(0, 2).map((t) => t.label).join(" · ") : `${byId.get(hub)?.title ?? ""} 줄기`;
      return { key: [...members].sort().join(","), name, members: sorted, hub, tags, strength: inside.reduce((a, r) => a + r.score, 0) / (inside.length || 1) };
    }).sort((x, y) => y.members.length - x.members.length || y.strength - x.strength);
  }, [projects, strong, strongDegree, tagInfo, byId]);
  const tabs = useGraphTabs();
  // 첫 말: 막막한 학생에게 숫자 대신 '자라고 있다'는 이야기로
  const headline = !projects.length ? "" : groups.length === 0
    ? "아직 줄기가 보이지 않아도 괜찮아. 기록이 쌓이면 경험끼리 저절로 이어질 거야."
    : groups.length === 1
      ? "네 경험이 한 줄기로 모이며 자라고 있어. 아래 카드를 눌러서 살펴봐."
      : `네 경험은 ${groups.length}갈래로 자라고 있어. 어느 쪽이든 키워 갈 수 있어.`;

  // ───── 배치: 기준을 넘는 연결로만 계산해서, '약한 연결 보기'를 켜도 점이 움직이지 않는다
  // 캔버스에 넘길 점·선. 바뀔 때만 새로 만든다 (점 위치는 캔버스가 기억)
  const ogNodes = useMemo<OGNode[]>(() => projects.map((p) => ({ id: p.id, label: p.title, weight: p.record_count, done: p.status === "done" })), [projects]);
  const ogLinks = useMemo<OGLink[]>(() => visible.map((r) => ({ key: edgeKey(r), a: r.a, b: r.b, score: r.score, weak: r.score < threshold })), [visible, threshold]);

  useEffect(() => {
    setSel((s) => {
      if (s?.type === "node" && !byId.has(s.id)) return null;
      if (s?.type === "edge" && !edgeByKey.has(s.key)) return null;
      return s;
    });
  }, [byId, edgeByKey]);

  // Esc 로 선택 해제
  useEffect(() => {
    if (!sel) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector(".overlay")) setSel(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sel]);

  const selNode = sel?.type === "node" ? byId.get(sel.id) : undefined;
  const selEdge = sel?.type === "edge" ? edgeByKey.get(sel.key) : undefined;
  const selGroup = sel?.type === "group" ? groups.find((g) => g.key === sel.key) : undefined;
  // 선택한 프로젝트와 이어진 것만 진하게
  const selectNode = (id: string) => setSel({ type: "node", id });
  const selectEdge = (r: GraphRelation) => setSel({ type: "edge", key: edgeKey(r) });
  const title = (id: string) => byId.get(id)?.title ?? "";
  const other = (r: GraphRelation, id: string) => (r.a === id ? r.b : r.a);

  // ───── 빈 화면: 프로젝트가 없음
  if (!projects.length) {
    return (
      <div className={`card ${styles.empty}`}>
        <Icon name="graph" />
        <h2>아직 프로젝트가 없어요</h2>
        <p>프로젝트를 만들고 기록을 남기면, 공통 태그를 바탕으로 프로젝트 사이의 연결을 그려 드려요.</p>
        <Link className="btn primary" href="/projects">프로젝트 관리로 가기</Link>
      </div>
    );
  }

  return (
    <div className="lm">
      <div className={`workspace ${styles.workspace}`}>
        {/* ───── 왼쪽: 그림 */}
        <div ref={(el) => { control.shellRef.current = el; }} className={"graph-shell og-shell" + (control.active && !control.locked ? " g-on" : "")}>
          <div className="graph-toolbar">
            <label className={styles.weakToggle}>
              <input type="checkbox" checked={showWeak} onChange={(e) => setShowWeak(e.target.checked)} disabled={valid.length === strong.length} />
              기준 미만 연결도 보기
              <span className={styles.weakCount}>{valid.length - strong.length}</span>
            </label>
            {strong.length === 0 && (
              <div className={styles.notice} role="status">
                {valid.length
                  ? `기준(${fmt(threshold)})을 넘는 연결이 아직 없어요. 옆의 '기준 미만 연결도 보기'로 약한 연결을 볼 수 있어요.`
                  : "아직 계산된 연결이 없어요. 기록을 남기면 공통 태그로 연결을 계산해요."}
              </div>
            )}
          </div>

          <ObsidianGraph
            ref={graph}
            nodes={ogNodes}
            links={ogLinks}
            selected={sel}
            onSelect={setSel}
            ariaLabel={`프로젝트 ${projects.length}개, 기준 이상 연결 ${strong.length}개`}
            control={control}
          />
          {/* 화면 읽기 프로그램·키보드용: 점을 Tab 으로 고를 수 있게 */}
          <ul className="sr-only">
            {projects.map((p) => (
              <li key={p.id}><button type="button" aria-pressed={sel?.type === "node" && sel.id === p.id} onClick={() => selectNode(p.id)}>{p.title}, 자료 {p.record_count}개, 연결 {strongDegree.get(p.id) ?? 0}개</button></li>
            ))}
          </ul>

          <div className="og-legend" aria-hidden="true">점 크기 = 자료 수 · 선이 밝을수록 가까운 프로젝트 · 점을 끌어 보세요</div>

          <LockButton c={control} />
          <GraphHint c={control} />
          <ZoomControls disabled={control.locked} onIn={() => graph.current?.zoomBy(1.3)} onOut={() => graph.current?.zoomBy(1 / 1.3)} onFit={() => graph.current?.fit()} />
        </div>

        {/* ───── 오른쪽: 상세 */}
        <aside className="lm-panel" aria-live="polite">
          {selNode ? (
            <>
              <div className="panel-label">프로젝트</div>
              <h2>{selNode.title}</h2>
              {selNode.topic && <p className="desc">{selNode.topic}</p>}
              <div className={styles.meta}>
                <span className={styles.badge + (selNode.status === "done" ? " " + styles.badgeDone : "")}>{STATUS_LABEL[selNode.status]}</span>
                {selNode.start_date && <span>{ym(selNode.start_date)}{selNode.end_date ? "–" + ym(selNode.end_date) : ""}</span>}
                <span>자료 {selNode.record_count}개</span>
              </div>

              <div className="section-title">연결된 프로젝트</div>
              {(neighbors.get(selNode.id) ?? []).length ? (
                <div className="next-list">
                  {(neighbors.get(selNode.id) ?? []).map((r) => (
                    <button key={edgeKey(r)} type="button" className="next-btn" onClick={() => selectEdge(r)}>
                      <i style={{ background: r.score >= threshold ? "var(--primary)" : "#A9B8D0" }} />
                      {title(other(r, selNode.id))}
                      <small>{fmt(r.score)}{r.score < threshold ? " · 기준 미만" : ""}</small>
                    </button>
                  ))}
                </div>
              ) : (
                <p className={styles.muted}>
                  기준({fmt(threshold)})을 넘는 연결이 아직 없어요. 기록이 쌓이면 다시 계산돼요.
                </p>
              )}

              <div className="panel-btns">
                <Link className="btn primary" href={`/projects/${selNode.id}`}>프로젝트 열기 <Icon name="chevR" /></Link>
                <button type="button" className="btn" onClick={() => setSel(null)}>선택 해제</button>
              </div>
            </>
          ) : selEdge ? (
            <>
              <div className="panel-label">연결</div>
              <h2 className={styles.pair}>
                <button type="button" onClick={() => selectNode(selEdge.a)}>{title(selEdge.a)}</button>
                <span aria-hidden="true">↔</span>
                <button type="button" onClick={() => selectNode(selEdge.b)}>{title(selEdge.b)}</button>
              </h2>
              <div className="score-card">
                <div className="score-top">
                  <span className={styles.scoreLabel}>유사도</span>
                  <span>{fmt(selEdge.score)}</span>
                </div>
                <div className={`bar ${styles.bar}`}>
                  <i style={{ width: `${Math.min(100, selEdge.score * 100)}%` }} />
                  <b style={{ left: `${Math.min(100, threshold * 100)}%` }} title={`기준 ${fmt(threshold)}`} />
                </div>
                <p className={styles.muted}>
                  {selEdge.score >= threshold ? `기준 ${fmt(threshold)} 이상이라 연결선으로 표시해요.` : `기준 ${fmt(threshold)}보다 낮은 약한 연결이에요.`}
                </p>
              </div>

              <div className="section-title">공통 태그 {selEdge.shared.length}개 <span className={styles.muted}>· 무게가 큰 태그부터</span></div>
              <div>
                {selEdge.shared.map((code) => (
                  <span key={code} className={"tag-chip " + (tagInfo[code]?.group ?? "")}>{tagInfo[code]?.label ?? code}</span>
                ))}
              </div>

              <div className="panel-btns">
                <Link className="btn" href={`/projects/${selEdge.a}`}>{short(title(selEdge.a), 9)} 열기</Link>
                <Link className="btn" href={`/projects/${selEdge.b}`}>{short(title(selEdge.b), 9)} 열기</Link>
              </div>
            </>
          ) : selGroup ? (
            <>
              <div className="panel-label">내 경험의 줄기</div>
              <h2 className="gs-title"><i className="gs-dot" aria-hidden="true" />{selGroup.name}</h2>
              <p className="gs-soft">
                {selGroup.members.length}개의 경험이 이 줄기로 이어져 있어. 이 중에서 유난히 즐거웠던 순간을 떠올려 보면, 다음에 해 보고 싶은 일이 보일지도 몰라.
              </p>
              <div className="section-title">이 줄기에 있는 경험</div>
              <div className="next-list">
                {selGroup.members.map((id) => (
                  <button key={id} type="button" className="next-btn" onClick={() => selectNode(id)}>
                    <i style={{ background: id === selGroup.hub ? "var(--primary)" : "#A9C3EC" }} />
                    {title(id)}
                    {id === selGroup.hub && <small>중심</small>}
                  </button>
                ))}
              </div>
              {selGroup.tags.length > 0 && (
                <>
                  <div className="section-title">함께 나온 키워드</div>
                  <div>{selGroup.tags.map((t) => <span key={t.code} className={"tag-chip " + (tagInfo[t.code]?.group ?? "")}>{t.label}</span>)}</div>
                </>
              )}
              <div className="section-title">이렇게 이어 가 볼 수도 있어</div>
              <div className="gs-steps">
                <Link className="gs-step" href={`/projects/${selGroup.hub}`}><b>{short(title(selGroup.hub), 14)}</b> 이어서 기록하기<Icon name="chevR" /></Link>
                {tabs && <button type="button" className="gs-step" onClick={() => tabs.go("explore")}>이 키워드로 <b>진로 탐색</b> 둘러보기<Icon name="chevR" /></button>}
              </div>
              <div className="panel-btns">
                <button type="button" className="btn" onClick={() => setSel(null)}>전체 줄기 보기</button>
              </div>
            </>
          ) : (
            <>
              {/* 숫자 요약 대신, 학생이 '나는 어떤 걸 반복해 왔지?'를 한눈에 (D093) */}
              <div className="gs-hero">
                <Mascot size={44} />
                <p>{headline}</p>
              </div>

              {groups.length > 0 && (
                <>
                  <div className="section-title">내 경험의 줄기</div>
                  <div className="gs-cards">
                    {groups.map((g) => (
                      <button key={g.key} type="button" className="gs-card" onClick={() => setSel({ type: "group", key: g.key, ids: g.members })}>
                        <span className="gs-card-top">
                          <i className="gs-dot" aria-hidden="true" />
                          <b>{g.name}</b>
                          <small>{g.members.length}개</small>
                        </span>
                        <span className="gs-card-members">{g.members.slice(0, 3).map(title).join(" · ")}{g.members.length > 3 ? ` 외 ${g.members.length - 3}` : ""}</span>
                        <span className="gs-card-bar" aria-hidden="true"><i style={{ width: `${Math.round(Math.min(1, g.strength / (maxScore || 1)) * 100)}%` }} /></span>
                      </button>
                    ))}
                  </div>
                </>
              )}

              {isolated.length > 0 && (
                <>
                  <div className="section-title">아직 혼자인 경험</div>
                  <p className="gs-soft">억지로 잇지 않아도 괜찮아. 기록이 쌓이면 저절로 이어지기도 하고, 혼자여서 특별한 경험일 수도 있어.</p>
                  <div className={styles.chips}>
                    {isolated.map((p) => (
                      <button key={p.id} type="button" className="pchip" onClick={() => selectNode(p.id)}>{p.title}</button>
                    ))}
                  </div>
                </>
              )}

              <div className="section-title">다음엔 뭘 해 볼까?</div>
              <div className="gs-steps">
                {groups[0] && <Link className="gs-step" href={`/projects/${groups[0].hub}`}>가장 큰 줄기 <b>{short(title(groups[0].hub), 12)}</b> 더 키우기<Icon name="chevR" /></Link>}
                {isolated[0] && <Link className="gs-step" href={`/projects/${isolated[0].id}`}>혼자인 <b>{short(isolated[0].title, 10)}</b>에 기록 더하기<Icon name="chevR" /></Link>}
                {tabs && <button type="button" className="gs-step" onClick={() => tabs.go("explore")}>전혀 다른 길도 <b>진로 탐색</b>에서 구경하기<Icon name="chevR" /></button>}
              </div>

              <Fold id="glinks-more" title="연결 자세히" defaultOpen={false} className="gs-more">
                <p className="desc">기록에서 찾은 태그가 겹치는 정도로 유사도를 계산해요. <b>{fmt(threshold)}</b> 이상이면 선으로 이어요.</p>
              <div className={styles.stats}>
                <div><b>{projects.length}</b><span>프로젝트</span></div>
                <div><b>{strong.length}</b><span>연결</span></div>
                <div><b>{isolated.length}</b><span>연결 없음</span></div>
              </div>

              {strong.length > 0 && (
                <>
                  <div className="section-title">가장 가까운 연결</div>
                  <div className="next-list">
                    {strong.slice(0, 6).map((r) => (
                      <button key={edgeKey(r)} type="button" className="next-btn" onClick={() => selectEdge(r)}>
                        <span className={styles.pairText}>{title(r.a)} ↔ {title(r.b)}</span>
                        <small>{fmt(r.score)}</small>
                      </button>
                    ))}
                  </div>
                </>
              )}

              {isolated.length > 0 && (
                <>
                  <div className="section-title">아직 연결이 없는 프로젝트</div>
                  <div className={styles.chips}>
                    {isolated.map((p) => (
                      <button key={p.id} type="button" className="pchip" onClick={() => selectNode(p.id)}>{p.title}</button>
                    ))}
                  </div>
                </>
              )}

              </Fold>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
