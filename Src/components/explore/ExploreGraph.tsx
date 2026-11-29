"use client";

// 진로 탐색 그래프 — 프로토타입 #/learning (연결 그래프 · 나의 배움 정리) 이식
//   진입: "어느 쪽이 더 궁금한가요?" 대학 진학 / 취업
//   대학 진학: 루트 → 추천 학과 → 개설 대학 (+ 근거 프로젝트 · 노트)
//   취업:     루트 → 추천 직무 → 채용공고 (+ 근거 프로젝트 · 노트)
// 오른쪽 패널은 '무엇을 추천하는지'와 '나와의 연결'만 먼저, 나머지는 '자세히' 안에 (D037).
// 추천은 서버(loadExplore)가 점수표와 내 기록 태그로 계산한 것만 보여 준다. 점수표가 없으면 '준비 중' 안내.
// 예시 데이터는 시연 모드(?demo=1)에서만, 화면 위 띠로 구분해서 보여 준다.
// 그림은 SVG (라이브러리 없음). 노트·스크랩·탐색 위치는 DB 에 저장한다 (시연 모드 제외). 체크리스트는 스크랩 화면에서.

import { useCallback, useEffect, useMemo, useRef, useState, Fragment } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createNote, moveNote, saveExplorePlace } from "@/app/(app)/graph/actions";
import { STATUS_LABEL, ym } from "@/components/projects/format";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { useToast } from "@/components/ui/Toast";
import { ScrapButton, useStudent } from "@/components/student/StudentData";
import { postingScrapInput } from "@/components/scraps/posting";
import type { GraphProject } from "@/components/graph/GraphView";
import type { ExNode, ExploreData } from "@/lib/server/explore/explore";
import { LENS_LABEL, type LensKey } from "@/lib/core/recommend/lenses";
import type { GraphNote } from "@/lib/server/student/notes";
import type { ScrapInput, ScrapLoc } from "@/lib/server/student/scraps";
import {
  PN, STARS, buildLayout, childrenOf, cleanPath, currentNode, findNode, nodeR, revealDelays,
  type LLink, type LNode, type Mode,
} from "./layout";
import { AddGraphNoteModal, NoteDock, ProjectDock } from "./NoteDock";
import styles from "./explore.module.css";

export interface ExplorePlace { mode: Mode | null; path: string[]; sel: string | null }

interface Props {
  data: ExploreData;
  projects: GraphProject[];
  notes: GraphNote[];
  place: ExplorePlace;
  open?: { note?: string; project?: string };
}

type Dock = { type: "note"; id: string } | { type: "project"; id: string } | null;
type View = { k: number; x: number; y: number };

const ACCENT = "#2C6CCB";
const COLORS: Record<string, string> = { root: "#1B2A4A", recommend: "#2C6CCB", target: "#80A5DE", posting: "#B7CCEC", info: "#FFFFFF", project: "#FADC67", note: ACCENT };
const STATUS_TEXT: Record<string, (kind: string) => string> = {
  "no-profiles": (k) => `${k} 점수표(DB)가 아직 비어 있어요. 점수표를 수집하면 내 기록의 태그로 추천을 계산해 보여 드려요.`,
  "no-records": () => "태그가 붙은 기록이 아직 없어요. 프로젝트 관리에서 기록을 남기면 추천을 계산할 수 있어요.",
  "no-match": (k) => `${k} 점수표와 내 기록의 태그가 겹치는 칸이 아직 없어요. 기록이 쌓이면 다시 계산돼요.`,
};
const snap = (v: number) => Math.max(240, Math.round(v / 40) * 40);
const short = (s: string, n = 14) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

const LENS_HINT: Record<LensKey, string> = {
  overall: "넓이와 깊이를 함께 본 점수",
  similar: "커리어넷 학과·직업 1,000여 곳 중 내 프로젝트와 이어지는 곳 (AI 가 이유와 함께 고름)",
  repeated: "여러 프로젝트에서 되풀이해 온 활동 기준",
  deep: "한 프로젝트를 깊게 한 경험 기준",
  interest: "내가 다뤄 온 주제 기준 (개인주제 프로젝트 우선)",
};

export function ExploreGraph({ data: raw, projects, notes: initialNotes, place, open }: Props) {
  // 추천 관점: 고른 관점의 추천으로 각 쪽의 children 을 바꿔 끼운다 (나머지 그래프 로직은 그대로)
  const [lens, setLens] = useState<LensKey>("overall");
  const data = useMemo<ExploreData>(() => {
    const pick = (s: ExploreData["college"]) => (s.lenses?.[lens]?.length ? { ...s, children: s.lenses[lens]! } : s);
    return { ...raw, college: pick(raw.college), career: pick(raw.career) };
  }, [raw, lens]);
  const router = useRouter();
  const toast = useToast();
  const { isScrapped } = useStudent();
  const demo = data.demo;

  // ───── 탐색 상태
  const [mode, setMode] = useState<Mode | null>(place.mode);
  const [path, setPath] = useState<string[]>(() => cleanPath(data, place.mode, place.path));
  const [sel, setSel] = useState<string | null>(() => (findNode(data, place.mode, place.sel) ? place.sel : null));
  const [dock, setDock] = useState<Dock>(() => (open?.note ? { type: "note", id: open.note } : open?.project ? { type: "project", id: open.project } : null));
  const [notes, setNotes] = useState(initialNotes);
  const [revealing, setRevealing] = useState(false);
  const [gen, setGen] = useState(0);
  const [hover, setHover] = useState<string | null>(null);
  const [adding, setAdding] = useState<string[] | null>(null);
  // 그래프 아래 공고 전체 목록: '모두 보기'를 눌렀을 때만 (D037)
  const [postings, setPostings] = useState<{ jobId: string; hi: string | null } | null>(null);
  const [moved, setMoved] = useState<Record<string, { x: number; y: number }>>({});
  const [dragPos, setDragPos] = useState<{ id: string; x: number; y: number } | null>(null);

  // ───── 화면 크기 · 확대
  const stage = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 900, h: 640 });
  const [view, setView] = useState<View>({ k: 1, x: 450, y: 260 });
  const [instant, setInstant] = useState(true);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => {
      const w = snap(el.clientWidth), h = snap(el.clientHeight);
      setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const noteCount = useCallback((pid: string) => notes.filter((n) => n.project_ids.includes(pid)).length, [notes]);
  const layout = useMemo(
    () => buildLayout({ data, mode, path, projects, notes, noteCount, moved }),
    [data, mode, path, projects, notes, noteCount, moved],
  );
  const nodes = useMemo(
    () => (dragPos ? layout.nodes.map((n) => (n.id === dragPos.id ? { ...n, x: dragPos.x, y: dragPos.y } : n)) : layout.nodes),
    [layout.nodes, dragPos],
  );
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  // ───── 생성 모션: 처음 만들 때(gen 증가)는 전부, 노드를 눌러 펼칠 때는 새로 생긴 것만
  const prevIds = useRef<Set<string>>(new Set());
  const revealAll = useRef(false);
  const delays = useMemo(() => {
    if (revealAll.current) return revealDelays(layout.nodes);
    const fresh = new Set(layout.nodes.filter((n) => !prevIds.current.has(n.id)).map((n) => n.id));
    return prevIds.current.size ? revealDelays(layout.nodes, fresh) : new Map<string, number>();
  }, [layout.nodes, gen]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    prevIds.current = new Set(layout.nodes.map((n) => n.id));
    if (revealAll.current) {
      revealAll.current = false;
      const total = Math.max(0, ...delays.values()) + 620;
      setRevealing(true);
      const t = setTimeout(() => setRevealing(false), total);
      return () => clearTimeout(t);
    }
  }, [layout.nodes]); // eslint-disable-line react-hooks/exhaustive-deps

  // ───── 화면 맞추기: 경로·자식·프로젝트·노트(글자 포함)가 모두 보이게 (0.45~1.25배)
  const fit = useCallback((list: LNode[] = nodes) => {
    const ns = list.filter((n) => n.kind !== "bg");
    const W = size.w, H = size.h;
    if (!ns.length) { setView({ k: 1, x: W / 2, y: H / 2 - 40 }); return; }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of ns) {
      const r = nodeR(n.kind);
      minX = Math.min(minX, n.x - r); maxX = Math.max(maxX, n.x + r + 135);
      minY = Math.min(minY, n.y - r - 10); maxY = Math.max(maxY, n.y + r + 24);
    }
    const padX = W < 600 ? 20 : 50, padTop = 64, padBottom = 56;
    const k = Math.min(1.25, Math.max(0.45, Math.min((W - padX * 2) / (maxX - minX), (H - padTop - padBottom) / (maxY - minY))));
    setView({ k, x: W / 2 - ((minX + maxX) / 2) * k, y: (padTop + H - padBottom) / 2 - ((minY + maxY) / 2) * k });
  }, [nodes, size]);
  const placeKey = `${mode}|${path.join(">")}|${gen}|${size.w}x${size.h}`;
  useEffect(() => { fit(layout.nodes); }, [placeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(() => setInstant(false), 50); return () => clearTimeout(t); }, []);


  // ───── 탐색 위치 저장 (profiles.ui_state). 시연 모드는 저장하지 않는다
  const lastPlace = useRef(JSON.stringify({ mode, path, sel })); // 처음 들어온 위치는 다시 저장하지 않는다
  useEffect(() => {
    const key = JSON.stringify({ mode, path, sel });
    if (demo || key === lastPlace.current) return;
    const t = setTimeout(() => { lastPlace.current = key; void saveExplorePlace({ mode, path, sel }); }, 800);
    return () => clearTimeout(t);
  }, [demo, mode, path, sel]);

  // Esc: 선택 해제
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector(".overlay")) { setSel(null); setDock(null); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // ───── 선택 · 강조
  const gsel = dock?.type === "note" ? "note:" + dock.id : dock?.type === "project" ? PN(dock.id) : sel;
  const gselExplore = !!gsel && !dock;
  const adj = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const l of layout.links) {
      if (!m.has(l.s)) m.set(l.s, new Set());
      if (!m.has(l.t)) m.set(l.t, new Set());
      m.get(l.s)!.add(l.t); m.get(l.t)!.add(l.s);
    }
    return m;
  }, [layout.links]);
  const dimNode = (n: LNode) => !!gsel && n.id !== gsel && n.id !== hover && !adj.get(gsel)?.has(n.id) && !(gselExplore && n.onPath);
  const touches = (l: LLink) => !!gsel && (l.s === gsel || l.t === gsel);
  const dimLink = (l: LLink) => !!gsel && !touches(l) && !(gselExplore && l.kind === "path");

  const cur = currentNode(data, mode, path);
  const loc: ScrapLoc = { mode, path, sel };

  // ───── 동작
  // 진학/취업을 고르면 바로 펼친다. 데이터는 이미 와 있으므로 가짜 로딩을 두지 않는다 (D008·D037)
  function chooseMode(m: Mode) {
    setMode(m); setPath([]); setMoved({}); setPostings(null); setDock(null); setSel(null);
    revealAll.current = true;
    setGen((g) => g + 1);
  }
  function reset() {
    setMode(null); setPath([]); setSel(null); setDock(null); setPostings(null); setMoved({});
  }
  function selectNode(node: ExNode) {
    if (!mode || revealing) return;
    setDock(null);
    if (node.kind === "info") { setSel(node.id); return; }
    // 공고를 누르면 패널만 바뀐다. 아래 전체 목록으로 화면이 내려가지 않는다 (D037)
    if (node.kind === "posting") { setSel(node.id); return; }
    if (node.kind === "root") { setPath([]); setPostings(null); }
    else if (node.kind === "target") setPath([node.parentId!, node.id]);
    else setPath([node.id]);
    setSel(node.id);
    setPostings(null);
  }
  function openNote(id: string) { setDock({ type: "note", id }); scrollTo("exDock"); }
  function openProject(pid: string) { setDock({ type: "project", id: pid }); scrollTo("exDock"); }
  function scrollTo(id: string) {
    setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 60);
  }
  function onNodeClick(n: LNode) {
    if (revealing) return;
    if (n.kind === "note" && n.noteId) return openNote(n.noteId);
    if (n.kind === "project" && n.pid) return openProject(n.pid);
    if (n.ref) selectNode(n.ref);
  }
  async function addNote(title: string, pids: string[]) {
    const r = await createNote(title, pids);
    toast(r.message || "노트를 만들지 못했어요");
    if (!r.ok || !r.data) return false;
    setNotes((list) => [...list, r.data!]);
    setDock({ type: "note", id: r.data.id });
    scrollTo("exDock");
    return true;
  }
  const defaultPids = () => (dock?.type === "project" ? [dock.id] : dock?.type === "note" ? notes.find((n) => n.id === dock.id)?.project_ids ?? [] : []);

  // ───── 끌기: 빈 곳 = 화면 이동, 노트·프로젝트 = 위치 옮기기
  const drag = useRef<{ id: number; sx: number; sy: number; vx: number; vy: number; moved: boolean; node?: LNode } | null>(null);
  const toWorld = (dx: number, dy: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    const s = rect ? size.w / rect.width : 1;
    return { dx: dx * s, dy: dy * s };
  };
  function onPointerDown(e: React.PointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return;
    const hit = (e.target as Element).closest<SVGGElement>("[data-node]");
    const node = hit ? byId.get(hit.dataset.node!) : undefined;
    if (hit && !(node && (node.kind === "note" || node.kind === "project"))) return; // 일반 노드는 click 으로
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false, node };
  }
  function onPointerMove(e: React.PointerEvent<SVGSVGElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const { dx, dy } = toWorld(e.clientX - d.sx, e.clientY - d.sy);
    if (Math.abs(dx) + Math.abs(dy) > 4) { if (!d.moved) setInstant(true); d.moved = true; }
    if (!d.moved) return;
    if (d.node) setDragPos({ id: d.node.id, x: d.node.x + dx / view.k, y: d.node.y + dy / view.k });
    else setView((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy }));
  }
  function onPointerUp(e: React.PointerEvent<SVGSVGElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    setInstant(false);
    if (d.node) {
      if (!d.moved) { onNodeClick(d.node); return; }
      const p = dragPos ?? { x: d.node.x, y: d.node.y };
      setDragPos(null);
      const pos = { x: Math.round(p.x), y: Math.round(p.y) };
      if (d.node.kind === "note" && d.node.noteId) {
        const id = d.node.noteId;
        setNotes((list) => list.map((n) => (n.id === id ? { ...n, pos } : n)));
        void moveNote(id, pos).then((r) => { if (!r.ok) toast("노트 위치를 저장하지 못했어요"); });
      } else setMoved((m) => ({ ...m, [d.node!.id]: pos }));
      return;
    }
    if (!d.moved && gsel) { setSel(null); setDock(null); } // 빈 곳을 누르면 선택 해제
  }
  // 확대·축소는 아래 +/− 버튼으로만 (사람 요청: 휠·트랙패드로 확대되는 게 불편).
  //   일반 휠·두 손가락 스크롤 → 막지 않는다 (페이지가 평소처럼 스크롤된다)
  //   트랙패드 핀치(브라우저가 ctrl+휠로 보냄)·Safari 제스처 → 그래프 위에서는 막는다 (페이지 전체가 확대되지 않게)
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => { if (e.ctrlKey) e.preventDefault(); };
    const onGesture = (e: Event) => e.preventDefault();
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("gesturestart", onGesture);
    el.addEventListener("gesturechange", onGesture);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("gesturestart", onGesture);
      el.removeEventListener("gesturechange", onGesture);
    };
  }, []);
  function zoomBy(f: number) {
    setInstant(false);
    setView((v) => {
      const k = Math.min(2.5, Math.max(0.35, v.k * f)), cx = size.w / 2, cy = size.h / 2;
      return { k, x: cx - ((cx - v.x) * k) / v.k, y: cy - ((cy - v.y) * k) / v.k };
    });
  }

  // ───── 스크랩 대상
  const scrapInput = (n: ExNode): ScrapInput | null =>
    n.scrapType ? { type: n.scrapType, ref_id: n.id, title: n.label, meta: { sub: n.sub }, loc: { mode, path: n.kind === "target" ? [n.parentId!, n.id] : [n.id], sel: n.id } } : null;
  const starOf = (n: LNode) => {
    if (demo) return false;
    if (n.kind === "project" && n.pid) return isScrapped("project", n.pid);
    if (n.kind === "note" && n.noteId) return isScrapped("note", n.noteId);
    if (n.ref?.scrapType) return isScrapped(n.ref.scrapType, n.id);
    return false;
  };

  // ───── 그리기
  const k = 1 / Math.max(view.k, 0.8); // 글자는 확대해도 너무 커지지 않게
  const side = mode ? data[mode] : null;
  const statusMsg = side && side.status !== "ready" && !path.length ? STATUS_TEXT[side.status]?.(mode === "college" ? "학과" : "직무") : null;

  function renderNode(n: LNode) {
    if (n.kind === "bg") return null;
    const r = nodeR(n.kind);
    const on = n.id === gsel, hov = n.id === hover, isFocus = n.id === layout.focusId, isNote = n.kind === "note";
    const delay = delays.get(n.id);
    const fs = 12 * k, fs2 = 9.5 * k;
    const tx = (isNote ? r * 1.2 : r) + 8;
    const ty = n.sub ? -fs * 0.55 : 0;
    return (
      <g key={gen + ":" + n.id} data-node={n.id} transform={`translate(${n.x} ${n.y})`}
        className={[styles.node, isNote ? styles.note : "", dimNode(n) ? styles.dim : ""].join(" ")}
        role="button" tabIndex={0} aria-label={`${n.label}${n.sub ? ", " + n.sub : ""}`} aria-pressed={on}
        onClick={() => { if (n.kind !== "note" && n.kind !== "project") onNodeClick(n); }}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onNodeClick(n); } }}
        onPointerEnter={() => setHover(n.id)} onPointerLeave={() => setHover((h) => (h === n.id ? null : h))}>
        <title>{n.label + (n.sub ? " · " + n.sub : "") + (n.ref?.score != null ? ` · ${demo ? "연결도" : "일치도"} ${n.ref.score}${demo ? "% (샘플)" : ""}` : "")}</title>
        <g className={delay != null ? styles.pop : undefined} style={delay != null ? { animationDelay: delay + "ms" } : undefined}>
          <circle className="halo" r={r + 8} fill={on || hov ? (isNote ? "rgba(44,108,203,.13)" : "rgba(44,108,203,.09)") : "transparent"} />
          {isNote ? (
            <>
              <rect x={-r * 1.2} y={-r * 0.95} width={r * 2.4} height={r * 1.9} rx={4} fill={ACCENT} />
              <path d={`M${-r * 0.6} ${-r * 0.3}H${r * 0.6}M${-r * 0.6} ${r * 0.3}H${r * 0.15}`} stroke="rgba(255,255,255,.92)" strokeWidth={1.5} strokeLinecap="round" />
            </>
          ) : n.kind === "project" ? (
            <>
              <rect x={-r} y={-r} width={r * 2} height={r * 2} rx={5} fill={COLORS.project} />
              <rect x={-r * 0.42} y={-r * 0.42} width={r * 0.84} height={r * 0.84} rx={2} fill="none" stroke="#fff" strokeWidth={1.6} />
            </>
          ) : (
            <circle r={r} fill={COLORS[n.kind] ?? COLORS.recommend} stroke={n.kind === "info" ? "#80A5DE" : "#fff"} strokeWidth={n.kind === "info" ? 2 : 1.5}
              style={isFocus ? { filter: "drop-shadow(0 0 7px rgba(44,108,203,.45))" } : undefined} />
          )}
          {on && <circle r={r + 8} fill="none" stroke={isNote ? ACCENT : "#1B2A4A"} strokeWidth={2} />}
          <text x={tx} y={ty} dominantBaseline="middle" fontSize={fs} strokeWidth={4 * k} className={styles.label + (isNote ? " " + styles.noteLabel : "")}>{short(n.label)}</text>
          {n.sub && <text x={tx} y={ty + fs * 1.15} dominantBaseline="middle" fontSize={fs2} strokeWidth={3 * k} className={styles.sub}>{short(n.sub, 22)}</text>}
          {starOf(n) && <text x={r * 0.95} y={-r * 0.95} textAnchor="middle" dominantBaseline="middle" fontSize={11 * k} strokeWidth={3 * k} className={styles.star}>★</text>}
        </g>
      </g>
    );
  }

  function renderLink(l: LLink, i: number) {
    const a = byId.get(l.s), b = byId.get(l.t);
    if (!a || !b) return null;
    const d = dimLink(l);
    const color = l.kind === "note" || l.kind === "path" ? (d ? "rgba(44,108,203,.14)" : "rgba(44,108,203,.7)") : d ? "rgba(128,165,222,.14)" : "rgba(128,165,222,.65)";
    const width = l.kind === "path" ? 2.2 : touches(l) ? 2.6 : l.kind === "note" ? 1.8 : 1.3;
    const delay = Math.max(delays.get(l.s) ?? -1, delays.get(l.t) ?? -1);
    // 선마다 붙던 이름표(추천 직무·선택 등)는 지웠다. 색과 범례로 충분하고, 궁금하면 선에 마우스를 올리면 보인다 (D037)
    return (
      <g key={gen + ":" + l.s + ">" + l.t + i} className={delay >= 0 ? styles.fade : undefined} style={delay >= 0 ? { animationDelay: delay + 260 + "ms" } : undefined}>
        {l.label && <title>{l.label}</title>}
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={width} strokeDasharray={l.kind === "evidence" ? "4 4" : undefined} />
      </g>
    );
  }

  const crumbs = mode ? [data[mode].root, ...path.map((id) => findNode(data, mode, id)).filter((n): n is ExNode => !!n)] : [];
  const dockNote = dock?.type === "note" ? notes.find((n) => n.id === dock.id) : undefined;
  const dockProject = dock?.type === "project" ? projects.find((p) => p.id === dock.id) : undefined;
  const selNode = findNode(data, mode, sel);
  const present = new Set(nodes.map((n) => n.kind));
  const legend = ([
    ["recommend", mode === "college" ? "추천 학과" : "추천 직무"],
    ["target", demo ? "추천 대학" : "개설 대학"],
    ["posting", "채용공고"],
    ["project", "내 프로젝트"],
    ["note", "내 노트"],
  ] as [string, string][]).filter(([k]) => present.has(k as LNode["kind"]));

  return (
    <>
      <div className="workspace">
        <section className="graph-shell" aria-label="진로 탐색 그래프">
          <div className="graph-toolbar">
            {/* 경로가 곧 '이전'·'처음부터' 역할 (D037) */}
            <div className="crumbs">
              {!mode ? <span className="lm-crumb current">탐색 시작</span> : (
                <>
                  <button className="lm-crumb" onClick={reset} aria-label="처음으로 (진학·취업 다시 고르기)">처음</button>
                  {crumbs.map((n, i) => (
                    <span key={n.id} style={{ display: "contents" }}>
                      <span className="crumb-sep">›</span>
                      <button className={"lm-crumb" + (i === crumbs.length - 1 ? " current" : "")} onClick={() => selectNode(n)} aria-label={`${n.label}(으)로 이동`}>{n.label}</button>
                    </span>
                  ))}
                </>
              )}
            </div>
            <div className="toolbar-actions">
              {mode && data[mode].lenses && (
                <label className="lens-pick" title={LENS_HINT[lens]}>
                  <span>추천 기준</span>
                  <select value={lens} onChange={(e) => { setLens(e.target.value as LensKey); setPath([]); setSel(null); setPostings(null); setMoved({}); }}>
                    {(Object.keys(LENS_LABEL) as LensKey[]).map((k) => (
                      <option key={k} value={k} disabled={!data[mode].lenses?.[k]?.length}>
                        {LENS_LABEL[k]}{data[mode].lenses?.[k]?.length ? "" : " (아직 없음)"}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {mode && <button className="tool-btn" onClick={() => setAdding(defaultPids())}>+ 노트</button>}
            </div>
          </div>

          <div className="stage" ref={stage} style={revealing ? { pointerEvents: "none" } : undefined}>
            <svg ref={svgRef} className={styles.svg} viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="xMidYMid meet"
              role="group" aria-label="탐색 그래프" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
              onPointerCancel={() => { drag.current = null; setDragPos(null); }}>
              <g className={styles.world + (instant ? " " + styles.instant : "")} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
                <g aria-hidden="true">
                  {STARS.links.map((l, i) => {
                    const a = STARS.nodes[+l.s.slice(2)], b = STARS.nodes[+l.t.slice(2)];
                    return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="rgba(128,165,222,.18)" strokeWidth={0.5} />;
                  })}
                  {STARS.nodes.map((s) => <circle key={s.id} cx={s.x} cy={s.y} r={s.r} fill={(s.tone ?? 0) > 0.8 ? "rgba(128,165,222,.38)" : "rgba(128,165,222,.2)"} />)}
                </g>
                {layout.links.map(renderLink)}
                {nodes.map(renderNode)}
              </g>
            </svg>
          </div>
          {mode && statusMsg && (
              <div className={styles.empty} role="status">
                <b>{mode === "college" ? "추천 학과" : "추천 직무"} 준비 중</b>{statusMsg}
                {!demo && <div style={{ marginTop: 10 }}><Link className="btn sm" href="/graph?demo=1">시연 모드로 예시 보기</Link></div>}
              </div>
            )}

          <div className={"decision" + (mode ? " hidden" : "")}>
            <div className="decision-inner">
              <h2>어느 쪽이 더 궁금한가요?</h2>
              <p className="lead">언제든 바꿀 수 있어요.</p>
              <div className="choice-grid">
                <button className="choice" onClick={() => chooseMode("college")}><span className="choice-icon">🎓</span><h3>대학 진학</h3><p>내 프로젝트와 이어진 추천 학과 → 대학 보기</p></button>
                <button className="choice" onClick={() => chooseMode("career")}><span className="choice-icon">💼</span><h3>취업</h3><p>내 강점과 맞는 직무·채용공고 보기</p></button>
              </div>
            </div>
          </div>

          {/* 범례: 지금 화면에 있는 종류만 (D037) */}
          {legend.length > 0 && (
            <div className="legend">
              {legend.map(([kind, label]) => (
                <span key={kind}>{kind === "project" ? <i className="sq" /> : kind === "note" ? <i className="nt" /> : <i style={{ background: COLORS[kind] }} />}{label}</span>
              ))}
            </div>
          )}
          <div className="zoom">
            <button onClick={() => zoomBy(1.3)} aria-label="확대">+</button>
            <button onClick={() => zoomBy(1 / 1.3)} aria-label="축소">−</button>
            <button onClick={() => { setInstant(false); fit(); }} aria-label="전체 보기" title="전체 보기">⤢</button>
          </div>
        </section>

        <aside className="lm-panel" aria-live="polite">
          {dockNote ? (
            <NotePanel note={dockNote} projects={projects} onProject={openProject} />
          ) : dockProject ? (
            <ProjectPanel project={dockProject} notes={noteCount(dockProject.id)} onAdd={() => setAdding([dockProject.id])} />
          ) : !mode || !cur ? (
            <>
              <div className="panel-label">진로 탐색</div>
              <h2>추천이 여기에 떠요</h2>
              <p className="desc">가운데에서 대학 진학이나 취업을 고르면, 내 기록과 이어진 곳을 보여 드려요.</p>
              {projects.length > 0 && (
                <More title={`내 프로젝트 ${projects.length}개`}>
                  <ProjectRows ids={projects.map((p) => p.id)} projects={projects} noteCount={noteCount} onOpen={openProject} />
                </More>
              )}
              {!projects.length && <p className="panel-hint">아직 프로젝트가 없어요. <Link href="/projects" style={{ color: "var(--primary)", fontWeight: 700 }}>프로젝트 관리</Link>에서 먼저 만들어 주세요.</p>}
              {demo && <Notice type="mock" />}
            </>
          ) : (
            <ExplorePanel
              node={selNode && selNode.kind !== "root" ? selNode : cur}
              current={cur}
              data={data}
              mode={mode}
              path={path}
              projects={projects}
              noteCount={noteCount}
              onPick={selectNode}
              onProject={openProject}
              onPostings={(jobId, hi) => { if (path[0] !== jobId) { const n = findNode(data, mode, jobId); if (n) selectNode(n); } setPostings({ jobId, hi }); scrollTo("exPostings"); }}
              onTemplate={(tpl) => router.push(`/portfolio?type=${tpl}&step=2`)}
              scrapInput={scrapInput}
              statusMsg={statusMsg}
            />
          )}
        </aside>
      </div>

      {postings && mode === "career" && (
        <Postings data={data} jobId={postings.jobId} hi={postings.hi} onClose={() => setPostings(null)} />
      )}

      <div id="exDock">
        {dockNote && (
          <NoteDock key={dockNote.id} note={dockNote} projects={projects} loc={loc}
            onChange={(n) => setNotes((list) => list.map((x) => (x.id === n.id ? n : x)))}
            onDeleted={(id) => { setNotes((list) => list.filter((x) => x.id !== id)); setDock(null); }}
            onClose={() => setDock(null)} />
        )}
        {dockProject && (
          <ProjectDock project={dockProject} notes={notes.filter((n) => n.project_ids.includes(dockProject.id))} loc={loc}
            onOpenNote={openNote} onAdd={() => setAdding([dockProject.id])} onClose={() => setDock(null)} />
        )}
      </div>

      {adding && (
        <AddGraphNoteModal projects={projects} preset={adding} onCreate={addNote} onClose={() => setAdding(null)} />
      )}
    </>
  );
}

// ───────── 오른쪽 패널 ─────────

// 기본으로 보이는 것 (D037): ① 무엇을 추천하는지(이름 · 연결도) ② 나와의 연결(내 기록의 낱말 · 근거 프로젝트)
// ③ 다음으로 고를 것(몇 개만) ④ 다음 단계 버튼 하나. 겹친 키워드 원문·계산·안내 문구·바깥 링크는 '자세히' 안에.

/** 접어 두는 칸: 처음 쓰는 학생에게는 필요 없는 세부 */
function More({ title = "자세히", children }: { title?: string; children: React.ReactNode }) {
  return (
    <details className="lm-more">
      <summary>{title}</summary>
      <div className="lm-more-body">{children}</div>
    </details>
  );
}

function ProjectRows({ ids, projects, noteCount, onOpen }: { ids: string[]; projects: GraphProject[]; noteCount: (pid: string) => number; onOpen: (pid: string) => void }) {
  const list = ids.map((id) => projects.find((p) => p.id === id)).filter((p): p is GraphProject => !!p);
  if (!list.length) return null;
  return (
    <div className="next-list">
      {list.map((p) => {
        const c = noteCount(p.id);
        return <button key={p.id} className="next-btn" onClick={() => onOpen(p.id)}><i className="sq" />{p.title}{c > 0 && <small>노트 {c}</small>}</button>;
      })}
    </div>
  );
}

function dot(kind: ExNode["kind"]) {
  if (kind === "info") return <i style={{ background: "#fff", border: "2px solid #80A5DE" }} />;
  return <i style={{ background: COLORS[kind] ?? COLORS.recommend }} />;
}

/** 거캠 학생 지원 가능 표시 (확인된 '가능'만, D37 원칙 그대로) */
const admLabel = (n: ExNode) => (n.admission?.tone === "alt" ? "대안학교 전형" : n.admission?.tone === "ok" ? "검정고시 가능" : "");

/** 머리: 종류 · 이름 · ★ */
function Head({ label, title, scrap }: { label: string; title: string; scrap?: React.ReactNode }) {
  return (
    <>
      <div className="panel-label">{label}</div>
      <div className="lm-title"><h2>{title}</h2>{scrap}</div>
    </>
  );
}

/** 연결도 막대. 계산식은 마우스를 올리거나 '자세히'에서. 면책은 한 줄로 (설계 원칙: 학생을 평가하지 않는다) */
function Meter({ node, demo }: { node: ExNode; demo: boolean }) {
  if (node.score == null) return null;
  return (
    <div className="lm-meter" title={node.breadth != null ? `넓이 ${node.breadth} · 깊이 ${node.depth} (각 50%)` : undefined}>
      <div className="lm-meter-top"><span>내 기록과 연결도{demo ? " (예시)" : ""}</span><b>{node.score}%</b></div>
      <div className="bar"><i style={{ width: Math.min(100, node.score) + "%" }} /></div>
      <p className="lm-fine">관련성일 뿐, 합격·취업 가능성이 아니에요.</p>
    </div>
  );
}

/** 나와의 연결: 내 기록의 낱말로 쓴 한 문장 + 근거 프로젝트. 낱말은 서버가 계산에 쓴 내 키워드 그대로 (새로 지어내지 않음) */
function Relation({ node, projects, onProject, why, via }: { node: ExNode; projects: GraphProject[]; onProject: (pid: string) => void; why: boolean; via?: ExNode | null }) {
  const ps = node.evidence.map((id) => projects.find((p) => p.id === id)).filter((p): p is GraphProject => !!p);
  // 대학은 그 학과의 연결을 물려받는다: "기사 작성 · 일상 브이로그 기록과 이어진 학과(문화콘텐츠학과)를 둔 대학이에요" (받침 상관없는 문장)
  const words = (via ? via.mine : node.mine) ?? [];
  const line = via
    ? <>{words.length ? <><b>{words.join(" · ")}</b> 기록과</> : "내 기록과"} 이어진 학과(<b>{via.label}</b>)를 둔 대학이에요.</>
    : words.length ? <><b>{words.join(" · ")}</b> 기록과 이어져요.</> : why && node.desc ? node.desc : null;
  if (!line && !ps.length) return null;
  return (
    <div className="lm-rel">
      <h3 className="section-title">나와의 연결</h3>
      {line && <p className="lm-rel-line">{line}</p>}
      {ps.length > 0 && (
        <div className="lm-rel-proj">
          {ps.map((p) => <button key={p.id} onClick={() => onProject(p.id)} title="이 프로젝트 보기"><i className="sq" />{p.title}</button>)}
        </div>
      )}
    </div>
  );
}

/** 다음으로 고를 것: 처음엔 몇 개만, 나머지는 펼쳐서 */
function NextList({ list, onPick, show = 4 }: { list: ExNode[]; onPick: (n: ExNode) => void; show?: number }) {
  const [all, setAll] = useState(false);
  const shown = all ? list : list.slice(0, show);
  return (
    <>
      <div className="next-list">
        {shown.map((n) => (
          <button key={n.id} className="next-btn" onClick={() => onPick(n)}>
            {dot(n.kind)}{n.kind === "posting" && n.posting ? n.posting.company : n.label}
            {n.score != null ? <small>{n.score}%</small>
              : n.kind === "posting" && n.posting ? <small>{short(n.posting.title, 16)}</small>
              : admLabel(n) ? <small className={"lm-adm-s adm-" + n.admission!.tone}>{admLabel(n)}</small> : null}
          </button>
        ))}
      </div>
      {list.length > show && <button className="lm-link" onClick={() => setAll((v) => !v)}>{all ? "접기" : `${list.length - show}개 더 보기`}</button>}
    </>
  );
}

interface PanelProps {
  node: ExNode;
  current: ExNode;
  data: ExploreData;
  mode: Mode;
  path: string[];
  projects: GraphProject[];
  noteCount: (pid: string) => number;
  onPick: (n: ExNode) => void;
  onProject: (pid: string) => void;
  onPostings: (jobId: string, hi: string | null) => void;
  onTemplate: (tpl: string) => void;
  scrapInput: (n: ExNode) => ScrapInput | null;
  statusMsg: string | null;
}

function ExplorePanel({ node, current, data, mode, path, projects, noteCount, onPick, onProject, onPostings, onTemplate, scrapInput, statusMsg }: PanelProps) {
  const { readOnly } = useStudent();
  const demo = data.demo;
  const star = (input: ScrapInput | null) =>
    !input ? null : readOnly ? <button className="scrap-btn" disabled title="시연 모드에서는 스크랩할 수 없어요"><Icon name="star" /></button> : <ScrapButton input={input} />;

  // 채용공고 한 건
  if (node.kind === "posting" && node.posting) {
    const o = node.posting;
    const job = data.career.children.find((j) => j.id === node.parentId);
    return (
      <>
        <Head label={demo ? "채용공고 (예시)" : "채용공고"} title={o.company} scrap={demo ? null : star(postingScrapInput(node, job?.label))} />
        <p className="desc">{o.title}</p>
        <PostingBadges o={o} />
        {!demo && node.url && <div className="panel-btns"><a className="btn sm primary" href={node.url} target="_blank" rel="noreferrer">원문 보기<Icon name="link" /></a></div>}
        <More>
          <PostingBody o={o} url={null} />
          {!demo && <button className="lm-link" onClick={() => onPostings(node.parentId!, node.id)}>이 직무 공고 모두 보기</button>}
          <Notice type={demo ? "mock" : "job"} />
        </More>
      </>
    );
  }

  // 진학/취업을 막 고른 자리: 추천 목록이 곧 답
  if (node.kind === "root") {
    const kids = childrenOf(data, mode, path);
    return (
      <>
        <Head label={node.label} title={mode === "college" ? "추천 학과" : "추천 직무"} />
        {statusMsg ? <div className={styles.statusBox}>{statusMsg}</div> : <p className="desc">내 기록과 가까운 순서예요. 눌러서 나와 어떻게 이어지는지 봐요.</p>}
        {kids.length > 0 && <NextList list={kids} onPick={onPick} show={6} />}
        {kids.some((k) => k.score != null) && <p className="lm-fine">연결도는 관련성일 뿐, 합격·취업 가능성이 아니에요.</p>}
        {node.evidence.length > 0 && (
          <More title="추천에 쓰인 내 프로젝트">
            <ProjectRows ids={node.evidence} projects={projects} noteCount={noteCount} onOpen={onProject} />
          </More>
        )}
        {demo && <Notice type="mock" />}
      </>
    );
  }

  const isJob = node.kind === "recommend" && mode === "career";
  const isMajor = node.kind === "recommend" && mode === "college";
  const isSchool = node.kind === "target";
  const kids = node.id === current.id ? childrenOf(data, mode, path) : [];
  const kindLabel = isMajor ? "추천 학과" : isJob ? "추천 직무" : demo ? "추천 대학" : "개설 대학";
  return (
    <>
      <Head label={kindLabel} title={node.label} scrap={demo && (isSchool || isJob) ? star({} as ScrapInput) : star(scrapInput(node))} />
      {isSchool && node.sub && <p className="desc">{node.sub}</p>}
      {isSchool && !demo && admLabel(node) && <span className={"lm-adm adm-" + node.admission!.tone}>{admLabel(node)}</span>}
      {/* "이게 나랑 무슨 관련?"이 먼저, 숫자는 그다음 (D037) */}
      <Relation node={node} projects={projects} onProject={onProject} why={node.kind === "recommend"} via={isSchool && node.parentId ? findNode(data, mode, node.parentId) : null} />
      <Meter node={node} demo={demo} />

      {(isJob || isMajor) && node.id === current.id && (
        <>
          <h3 className="section-title">{isJob ? (demo ? "채용공고 (예시)" : "채용공고") : demo ? "추천 대학" : "개설 대학"}{kids.length ? ` ${kids.length}` : ""}</h3>
          {kids.length ? <NextList list={kids} onPick={onPick} />
            : <p className="lm-fine">{isJob ? "지금 맞는 공고가 없어요. 자세히에서 다른 곳 공고를 찾아볼 수 있어요." : "이 학과의 개설 대학 정보가 아직 없어요."}</p>}
        </>
      )}

      {(isJob || isSchool) && (
        <div className="panel-btns">
          <button className="btn sm primary" onClick={() => onTemplate("portfolio-project")}><Icon name="file" />포트폴리오 만들기</button>
          {isSchool && <button className="btn sm" onClick={() => onTemplate("altform-dongguk-2027")}>대체서식</button>}
        </div>
      )}

      <More>
        {node.tags && node.tags.length > 0 && (
          <>
            <h4 className="lm-more-h">{demo ? "강점 키워드" : "겹친 키워드"} <span>점수표 칸 ← 내 기록의 낱말</span></h4>
            <div className="tags">{node.tags.map((t) => <span key={t} className="tag">{t}</span>)}</div>
          </>
        )}
        {node.breadth != null && (
          <p className="lm-fine">
            연결도 = 넓이 {node.breadth} × 50% + 깊이 {node.depth} × 50%.
            넓이는 내 프로젝트 전체에서 겹친 정도, 깊이는 가장 많이 겹친 프로젝트 하나에서 겹친 정도예요.
          </p>
        )}
        {isSchool && !demo && <AdmissionBox a={node.admission} />}
        {isJob && !demo && kids.length > 0 && <button className="lm-link" onClick={() => onPostings(node.id, null)}>공고 목록 크게 보기</button>}
        {isJob && node.links && node.links.length > 0 && (
          <>
            <h4 className="lm-more-h">다른 곳에서 공고 찾기</h4>
            <div className="next-list">
              {node.links.map((l) => <a key={l.url} className="next-btn" href={l.url} target="_blank" rel="noreferrer">{dot("posting")}{l.label}<small>새 창</small></a>)}
            </div>
          </>
        )}
        {!demo && node.url && <a className="lm-link" href={node.url} target="_blank" rel="noreferrer">{isSchool ? "대학 홈페이지" : "커리어넷에서 자세히 보기"}</a>}
        {(isMajor || isSchool) && <Notice type="school" />}
        {isSchool && <Notice type="form" />}
      </More>
      {demo && <Notice type="mock" />}
    </>
  );
}

function ProjectPanel({ project, notes, onAdd }: { project: GraphProject; notes: number; onAdd: () => void }) {
  return (
    <>
      <div className="panel-label">프로젝트</div>
      <h2>{project.title}</h2>
      <p className="desc">{[project.topic, project.start_date ? ym(project.start_date) + (project.end_date ? " – " + ym(project.end_date) : "") : "", STATUS_LABEL[project.status]].filter(Boolean).join(" · ")}</p>
      <div className="tags" style={{ marginTop: 12 }}><span className="tag">자료 {project.record_count}개</span><span className="tag">연결 노트 {notes}개</span></div>
      <div className="panel-btns">
        <button className="btn sm primary" onClick={onAdd}><Icon name="plus" />노트 추가</button>
        <Link className="btn sm" href={`/projects/${project.id}?tab=gnotes`}>프로젝트 관리</Link>
      </div>
      <p className="panel-hint">연결된 노트는 그래프 아래에 모여 있어요.</p>
    </>
  );
}

function NotePanel({ note, projects, onProject }: { note: GraphNote; projects: GraphProject[]; onProject: (pid: string) => void }) {
  return (
    <>
      <div className="panel-label">내 노트</div>
      <h2>{note.title || "제목 없음"}</h2>
      <p className="desc">그래프 아래에서 바로 고칠 수 있어요.</p>
      <h3 className="section-title">연결된 프로젝트</h3>
      {note.project_ids.length ? (
        <div className="next-list">
          {note.project_ids.map((pid) => {
            const p = projects.find((x) => x.id === pid);
            return p ? <button key={pid} className="next-btn" onClick={() => onProject(pid)}><i className="sq" />{p.title}</button> : null;
          })}
        </div>
      ) : <div className="hint">연결된 프로젝트가 없어요.</div>}
      <p className="panel-hint">노트 노드를 끌어서 위치를 옮길 수 있어요.</p>
    </>
  );
}

// ───────── 채용공고 목록 (시연 모드에서만 데이터가 있다) ─────────

function Postings({ data, jobId, hi, onClose }: { data: ExploreData; jobId: string; hi: string | null; onClose: () => void }) {
  const job = data.career.children.find((j) => j.id === jobId);
  const list = data.career.next[jobId] ?? [];
  if (!job) return null;
  return (
    <section id="exPostings" className="postings" aria-label="채용공고 목록">
      <div className="ph">
        <span className="nd-kind proj"><i />채용공고</span>
        <h3>{job.label} <small>{data.demo ? `${list.length}건 · 예시` : list.length ? `지금 모집 중 ${list.length}건 · 최신순` : "지금 맞는 공고가 없어요"}</small></h3>
        <button className="icon-btn" onClick={onClose} aria-label="닫기"><Icon name="x" /></button>
      </div>
      {data.demo || list.length ? (
        <>
          {data.demo && <Notice type="mock" extra="실제 공고는 원문을 직접 확인하세요." />}
          {list.map((n) => n.posting && (
            <details key={n.id} className={"posting" + (n.id === hi ? " on" : "")} open={n.id === hi}>
              <summary>
                <span className="pt-main">
                  <span className="co">{n.posting.company}</span>
                  <span className="tt">{n.posting.title}</span>
                </span>
                <PostingBadges o={n.posting} compact />
                <span className="mt">{n.posting.location}{n.posting.start ? ` · ${n.posting.start.slice(5).replace("-", "/")} 등록` : ` · 마감 ${n.posting.deadline}`}</span>
                {!data.demo && (() => { const input = postingScrapInput(n, job.label); return input && <ScrapButton input={input} className="pt-scrap" />; })()}
              </summary>
              <div className="pb">
                <PostingBody o={n.posting} url={data.demo ? null : n.url ?? null} />
                {data.demo && <><h5>내 메모 <span className="hint">· 시연 모드에서는 저장하지 않아요</span></h5>
                <textarea className="memo" disabled placeholder="실제 채용공고가 연결되면 메모를 남길 수 있어요." /></>}
              </div>
            </details>
          ))}
        </>
      ) : (
        <div className={styles.statusBox}>
          <b>공공기관 공고 중 이 직무와 맞는 모집이 지금은 없어요.</b>
          <p className="hint" style={{ margin: "4px 0 0" }}>민간 기업 공고는 아래에서 바로 찾아볼 수 있어요.</p>
          <div className="next-list" style={{ marginTop: 8 }}>
            {(job.links ?? []).map((l) => <a key={l.url} className="next-btn" href={l.url} target="_blank" rel="noreferrer">{l.label}<small>새 창</small></a>)}
          </div>
        </div>
      )}
    </section>
  );
}

// ───────── 채용공고 한 건 (패널·목록 공용) ─────────

type PostingInfo = NonNullable<ExNode["posting"]>;

/** 학력무관·고졸 가능은 거캠 학생에게 가장 중요한 정보라 초록으로 먼저 (판단기록 D31) */
function PostingBadges({ o, compact }: { o: PostingInfo; compact?: boolean }) {
  const list = o.badges ?? [];
  if (!list.length) return null;
  return (
    <span className={"pt-badges" + (compact ? " compact" : "")}>
      {list.slice(0, compact ? 2 : 4).map((b) => (
        <span key={b} className={"pt-badge" + (b === "학력무관" || b === "고졸 가능" ? " ok" : b === "신입" ? " new" : "")}>{b}</span>
      ))}
    </span>
  );
}

function PostingBody({ o, url }: { o: PostingInfo; url: string | null }) {
  const md = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.slice(5).replace("-", "/") : d);
  const files = o.files ?? [];
  return (
    <div className="pt-body">
      <dl className="pt-meta">
        <div><dt>근무지</dt><dd>{o.location}</dd></div>
        {o.summary && <div><dt>형태</dt><dd>{o.summary}</dd></div>}
        {o.start && <div><dt>등록</dt><dd>{md(o.start)}</dd></div>}
        <div><dt>마감</dt><dd>{md(o.deadline)}</dd></div>
      </dl>
      {!!o.stages?.length && (
        <div className="pt-stages" aria-label="전형 단계">
          {o.stages.map((st, i) => <Fragment key={st}>{i > 0 && <i aria-hidden>›</i>}<span>{st}</span></Fragment>)}
        </div>
      )}
      {o.requirements.length > 0 && <><h5>지원 자격</h5><ul className="pt-req">{o.requirements.slice(0, 3).map((r) => <li key={r}>{r}</li>)}</ul></>}
      {o.preferred.length > 0 && <><h5>우대</h5><div className="chips">{o.preferred.map((r) => <span key={r} className="chip">{r}</span>)}</div></>}
      {(url || files.length > 0) && (
        <div className="pt-actions">
          {url && <a className="btn sm primary" href={url} target="_blank" rel="noreferrer">원문 보기<Icon name="link" /></a>}
          {files.filter((f) => f.kind !== "기타").slice(0, 2).map((f) => (
            <a key={f.url} className="btn sm" href={f.url} target="_blank" rel="noreferrer" title={f.name}>{f.kind} 받기</a>
          ))}
        </div>
      )}
    </div>
  );
}

// ───────── 대학: 거캠 학생 지원 가능 정보 (판단기록 D37) ─────────

/** 확인된 "가능"만 보여 준다. 대학 단위 "불가"는 말하지 않는다(추출 누락 가능). 대체서식은 참고 + 원문 쪽 */
function AdmissionBox({ a }: { a?: ExNode["admission"] }) {
  if (!a) return null;
  return (
    <div className={"adm adm-" + a.tone}>
      <div className="adm-head">
        <span className="adm-badge">{a.tone === "alt" ? "대안학교 전형" : a.tone === "ok" ? "검정고시 지원 가능" : "모집요강 확인 필요"}</span>
        {a.badge && a.tone !== "unknown" && <span className="adm-sub">{a.badge}</span>}
        {a.checkedAt && <span className="adm-date">2027 모집요강 · {a.checkedAt.slice(5).replace("-", "/")} 확인</span>}
      </div>
      {a.tracks.length > 0 ? (
        <ul className="adm-tracks">
          {a.tracks.map((t) => (
            <li key={t.track}>
              <b>{t.track}</b>
              <span>{[t.altForm && t.altForm !== "없음" ? `대체서식 ${t.altForm}(참고)` : "", t.note].filter(Boolean).join(" · ")}</span>
              {t.page && <small>{t.page}</small>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="adm-empty">아직 이 대학 모집요강을 읽지 못했어요. 수능(정시)은 고졸 검정고시로 지원할 수 있어요.</p>
      )}
      {a.sourceUrl && <a className="adm-src" href={a.sourceUrl} target="_blank" rel="noreferrer">모집요강 원문(PDF) 보기</a>}
    </div>
  );
}
