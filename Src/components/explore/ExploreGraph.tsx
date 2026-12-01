"use client";

// 진로 탐색 그래프 — 프로토타입 #/learning (연결 그래프 · 나의 배움 정리) 이식
//   진입: "어느 쪽이 더 궁금한가요?" 대학 진학 / 취업
//   대학 진학: 루트 → 추천 학과 → 개설 대학 → 준비 정보 (+ 근거 프로젝트 · 노트)
//   취업:     루트 → 추천 직무 → 채용공고 · 준비 정보 (+ 근거 프로젝트 · 노트)
// 추천은 서버(loadExplore)가 점수표와 내 기록 태그로 계산한 것만 보여 준다. 점수표가 없으면 '준비 중' 안내.
// 예시 데이터는 시연 모드(?demo=1)에서만, 화면 위 띠로 구분해서 보여 준다.
// 그림은 SVG (라이브러리 없음). 노트·스크랩·체크리스트·탐색 위치는 DB 에 저장한다 (시연 모드 제외).

import { GraphHint, LockButton, pinchOf, useGraphControl, ZoomControls } from "@/components/graph/GraphControls";
import { useCallback, useEffect, useMemo, useRef, useState, Fragment } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createNote, moveNote, rerollSimilarAction, saveExplorePlace, undoSimilarAction } from "@/app/(app)/graph/actions";
import { STATUS_LABEL, ym } from "@/components/projects/format";
import { LoadingDots } from "@/components/ui/LoadingDots";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { useToast } from "@/components/ui/Toast";
import { ScrapButton, TodoList, useStudent } from "@/components/student/StudentData";
import { postingScrapInput } from "@/components/scraps/posting";
import type { GraphProject } from "@/components/graph/GraphView";
import type { ExNode, ExploreData } from "@/lib/server/explore/explore";
import { LENS_LABEL, type LensKey } from "@/lib/core/recommend/lenses";
import type { GraphNote } from "@/lib/server/student/notes";
import type { ScrapInput, ScrapLoc } from "@/lib/server/student/scraps";
import { CHECKLIST, INFO_LEAVES } from "./info";
import {
  PN, STARS, buildLayout, childrenOf, cleanPath, currentNode, findNode, nodeR, revealDelays,
  type LLink, type LNode, type Mode,
} from "./layout";
import { AddGraphNoteModal, NoteDock, ProjectDock } from "./NoteDock";
import styles from "./explore.module.css";

/** 좌표를 소수 둘째 자리로 — 서버(Node)와 브라우저의 cos·sin 끝자리가 달라 생기는 hydration 경고 방지 (D092) */
const q = (v: number) => Math.round(v * 100) / 100;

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

const RANK_STEP = 5;
const UNI_STEP = 8;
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
  // 점수 관점은 15위까지 받아 5개씩 보여 준다: 0 → 1–5위, 1 → 6–10위, 2 → 11–15위 (D108)
  const [rankPage, setRankPage] = useState(0);
  // 학과를 고른 뒤 개설 대학: 서버는 24곳까지, 화면은 8곳씩 '다른 대학 보기' (D122)
  const [uniPage, setUniPage] = useState(0);
  const data = useMemo<ExploreData>(() => {
    const pick = (s: ExploreData["college"]) => {
      const list = s.lenses?.[lens]?.length ? s.lenses[lens]! : s.children;
      return { ...s, children: lens === "similar" ? list : list.slice(rankPage * RANK_STEP, rankPage * RANK_STEP + RANK_STEP) };
    };
    const c = pick(raw.college);
    const next = uniPage ? Object.fromEntries(Object.entries(c.next).map(([k, v]) => [k, v.slice(uniPage * UNI_STEP, uniPage * UNI_STEP + UNI_STEP)])) : Object.fromEntries(Object.entries(c.next).map(([k, v]) => [k, v.slice(0, UNI_STEP)]));
    return { ...raw, college: { ...c, next }, career: pick(raw.career) };
  }, [raw, lens, rankPage, uniPage]);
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
  const [loading, setLoading] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [gen, setGen] = useState(0);
  const [hover, setHover] = useState<string | null>(null);
  const [adding, setAdding] = useState<string[] | null>(null);
  const [postings, setPostings] = useState<{ jobId: string; hi: string | null } | null>(() => {
    const p = cleanPath(data, place.mode, place.path);
    return place.mode === "career" && p.length ? { jobId: p[0], hi: null } : null;
  });
  const [moved, setMoved] = useState<Record<string, { x: number; y: number }>>({});
  const [dragPos, setDragPos] = useState<{ id: string; x: number; y: number } | null>(null);

  // ───── 화면 크기 · 확대
  const stage = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const control = useGraphControl();
  const ctl = useRef(control);
  useEffect(() => { ctl.current = control; });
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; mx: number; my: number; view: View } | null>(null);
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
    () => (loading ? { nodes: [] as LNode[], links: [] as LLink[], focusId: null } : buildLayout({ data, mode, path, projects, notes, noteCount, moved })),
    [loading, data, mode, path, projects, notes, noteCount, moved],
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
  const placeKey = `${mode}|${path.join(">")}|${loading}|${size.w}x${size.h}`;
  useEffect(() => { fit(layout.nodes); }, [placeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(() => setInstant(false), 50); return () => clearTimeout(t); }, []);


  // ───── 탐색 위치 저장 (profiles.ui_state). 시연 모드는 저장하지 않는다
  const lastPlace = useRef(JSON.stringify({ mode, path, sel })); // 처음 들어온 위치는 다시 저장하지 않는다
  useEffect(() => {
    const key = JSON.stringify({ mode, path, sel });
    if (demo || loading || key === lastPlace.current) return;
    const t = setTimeout(() => { lastPlace.current = key; void saveExplorePlace({ mode, path, sel }); }, 800);
    return () => clearTimeout(t);
  }, [demo, loading, mode, path, sel]);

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
  function generate(ms: number) {
    setDock(null); setSel(null);
    setLoading(true);
    setTimeout(() => {
      revealAll.current = true;
      setLoading(false);
      setGen((g) => g + 1);
    }, ms);
  }
  function chooseMode(m: Mode) {
    setMode(m); setPath([]); setMoved({}); setPostings(null); setRankPage(0);
    generate(1200);
  }
  function reset() {
    setRankPage(0);
    setMode(null); setPath([]); setSel(null); setDock(null); setPostings(null); setMoved({});
  }
  // ───── 다음 순위 · AI로 다시 추천 (D108)
  const rankTotal = mode ? (raw[mode].lenses?.[lens]?.length ?? raw[mode].children.length) : 0;
  const rankPages = Math.max(1, Math.ceil(rankTotal / RANK_STEP));
  const curMajor = mode === "college" && path.length === 1 ? path[0] : null;
  const uniTotal = curMajor ? (raw.college.next[curMajor]?.length ?? 0) : 0;
  const uniPages = Math.max(1, Math.ceil(uniTotal / UNI_STEP));
  function nextUnis() {
    setUniPage((p) => (p + 1) % uniPages);
    setSel(null); setPostings(null); setMoved({});
    generate(400);
  }
  // 다른 학과로 옮기거나 처음으로 가면 대학 쪽은 1쪽부터
  const pathKey = path.join(">");
  const lastPathKey = useRef(pathKey);
  useEffect(() => {
    if (lastPathKey.current === pathKey) return;
    const prevMajor = lastPathKey.current.split(">")[0];
    lastPathKey.current = pathKey;
    if (path[0] !== prevMajor) setUniPage(0);
  }, [pathKey]); // eslint-disable-line react-hooks/exhaustive-deps
  function nextRank() {
    setRankPage((p) => (p + 1) % rankPages);
    setPath([]); setPostings(null); setMoved({});
    generate(450);
  }
  const [rerolling, setRerolling] = useState(false);
  // 새 추천이 서버에서 도착한(raw 가 바뀐) 뒤에 그래프를 펼친다. 먼저 펼치면 옛 목록이 잠깐 보였다가 바뀐다
  const afterData = useRef<string | null>(null);
  useEffect(() => {
    if (afterData.current === null) return;
    const msg = afterData.current;
    afterData.current = null;
    setPath([]); setPostings(null); setMoved({});
    generate(350);
    setRerolling(false);
    if (msg) toast(msg);
  }, [raw]); // eslint-disable-line react-hooks/exhaustive-deps
  async function reroll() {
    if (!mode || rerolling) return;
    setRerolling(true);
    const r = await rerollSimilarAction(mode);
    if (!r.ok) { setRerolling(false); toast(r.message); return; }
    afterData.current = r.data && r.data.left > 0 ? `새 추천이에요 · 오늘 ${r.data.left}번 더 할 수 있어요` : "새 추천이에요 · 오늘 다시 추천은 다 썼어요";
    router.refresh();
  }
  async function undoReroll() {
    if (!mode || rerolling) return;
    setRerolling(true);
    const r = await undoSimilarAction(mode);
    if (!r.ok) { setRerolling(false); toast(r.message); return; }
    afterData.current = "이전 추천으로 돌아왔어요";
    router.refresh();
  }
  function selectNode(node: ExNode) {
    if (!mode || revealing) return;
    setDock(null);
    if (node.kind === "info") { setSel(node.id); return; }
    if (node.kind === "posting") { setSel(node.id); setPostings({ jobId: node.parentId!, hi: node.id }); scrollTo("exPostings"); return; }
    if (node.kind === "root") { setPath([]); setPostings(null); }
    else if (node.kind === "target") setPath([node.parentId!, node.id]);
    else setPath([node.id]);
    setSel(node.id);
    if (node.kind === "recommend" && mode === "career") setPostings({ jobId: node.id, hi: null });
    else setPostings(null);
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

  // ───── 끌기: 빈 곳 = 화면 이동, 노트·프로젝트 = 위치 옮기기
  const drag = useRef<{ id: number; sx: number; sy: number; vx: number; vy: number; moved: boolean; node?: LNode } | null>(null);
  const toWorld = (dx: number, dy: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    const s = rect ? size.w / rect.width : 1;
    return { dx: dx * s, dy: dy * s };
  };
  /** 화면 좌표 → svg 좌표(viewBox 단위) */
  const svgPoint = (e: { clientX: number; clientY: number }) => {
    const el = svgRef.current, rect = el?.getBoundingClientRect();
    // viewBox 폭을 직접 읽는다 (휠 처리기는 처음 한 번만 만들어서 size 상태가 옛값일 수 있다)
    const s = el && rect?.width ? el.viewBox.baseVal.width / rect.width : 1;
    return { x: (e.clientX - (rect?.left ?? 0)) * s, y: (e.clientY - (rect?.top ?? 0)) * s };
  };
  function onPointerDown(e: React.PointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return;
    // 한 번 누르면 휠·두 손가락 확대가 켜진다 (D094)
    control.activate();
    pts.current.set(e.pointerId, svgPoint(e));
    if (pts.current.size === 2) {
      drag.current = null; setDragPos(null);
      if (!control.locked) { setInstant(true); pinch.current = { ...pinchOf(pts.current), view }; }
      return;
    }
    const hit = (e.target as Element).closest<SVGGElement>("[data-node]");
    const node = hit ? byId.get(hit.dataset.node!) : undefined;
    if (hit && !(node && (node.kind === "note" || node.kind === "project"))) return; // 일반 노드는 click 으로
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false, node };
  }
  function onPointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (pts.current.has(e.pointerId)) pts.current.set(e.pointerId, svgPoint(e));
    const pz = pinch.current;
    if (pz && pts.current.size === 2) {
      const now = pinchOf(pts.current);
      const k = Math.min(2.5, Math.max(0.35, pz.view.k * (now.d / pz.d)));
      setView({ k, x: now.mx - ((pz.mx - pz.view.x) * k) / pz.view.k, y: now.my - ((pz.my - pz.view.y) * k) / pz.view.k });
      return;
    }
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const { dx, dy } = toWorld(e.clientX - d.sx, e.clientY - d.sy);
    if (Math.abs(dx) + Math.abs(dy) > 4) { if (!d.moved) setInstant(true); d.moved = true; }
    if (!d.moved) return;
    if (d.node) setDragPos({ id: d.node.id, x: d.node.x + dx / view.k, y: d.node.y + dy / view.k });
    else if (!control.locked) setView((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy })); // 고정이면 화면은 그대로
  }
  function onPointerUp(e: React.PointerEvent<SVGSVGElement>) {
    pts.current.delete(e.pointerId);
    if (pinch.current && pts.current.size < 2) { pinch.current = null; setInstant(false); return; }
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
  // 휠 확대는 그래프를 한 번 누른 뒤에만 (D094 — 예전엔 휠 확대가 불편하다는 요청으로 버튼만 있었다).
  //   꺼져 있을 때: 일반 휠·두 손가락 스크롤은 막지 않는다(페이지 스크롤) + 잠깐 안내
  //   트랙패드 핀치(브라우저가 ctrl+휠로 보냄)·Safari 제스처 → 그래프 위에서는 늘 막는다 (페이지 전체가 확대되지 않게)
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!ctl.current.enabledRef.current) { if (e.ctrlKey) e.preventDefault(); ctl.current.nudge(); return; }
      e.preventDefault();
      const p = svgPoint(e);
      setInstant(true);
      setView((v) => {
        const k = Math.min(2.5, Math.max(0.35, v.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016))));
        return { k, x: p.x - ((p.x - v.x) * k) / v.k, y: p.y - ((p.y - v.y) * k) / v.k };
      });
    };
    const onGesture = (e: Event) => e.preventDefault();
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("gesturestart", onGesture);
    el.addEventListener("gesturechange", onGesture);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("gesturestart", onGesture);
      el.removeEventListener("gesturechange", onGesture);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- svgPoint 는 ref·크기만 읽는다
  function zoomBy(f: number) {
    if (control.locked) return;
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

  // 체크리스트 노드 (D109): 지금 학교·직무의 할 일. 스크랩 화면과 같은 todos 키
  const { todos } = useStudent();
  const todoKeyOf = (): { key: string; defaults: string[]; label: string } | null => {
    const c = currentNode(data, mode, path);
    if (!c || c.kind === "root") return null;
    return c.kind === "target"
      ? { key: "university:" + c.id, defaults: CHECKLIST.university, label: c.label }
      : { key: "job:" + c.id, defaults: CHECKLIST.job, label: c.label };
  };
  const todoCount = () => {
    const t = todoKeyOf();
    if (!t) return { done: 0, all: 0 };
    const mine = todos.filter((x) => x.key === t.key);
    return mine.length ? { done: mine.filter((x) => x.done).length, all: mine.length } : { done: 0, all: t.defaults.length };
  };
  const todoSub = (_: ExNode) => { const c = todoCount(); return c.all ? `할 일 ${c.done}/${c.all}` : "할 일"; };
  const todoDone = (_: ExNode) => { const c = todoCount(); return c.all > 0 && c.done === c.all; };

  function renderNode(n: LNode) {
    if (n.kind === "bg") return null;
    const r = nodeR(n.kind);
    const on = n.id === gsel, hov = n.id === hover, isFocus = n.id === layout.focusId, isNote = n.kind === "note";
    const delay = delays.get(n.id);
    const fs = 12 * k, fs2 = 9.5 * k;
    const tx = (isNote ? r * 1.2 : r) + 8;
    const ty = n.sub ? -fs * 0.55 : 0;
    return (
      <g key={gen + ":" + n.id} data-node={n.id} transform={`translate(${q(n.x)} ${q(n.y)})`}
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
          ) : n.ref?.action === "checklist" ? (
            <>
              <rect x={-r} y={-r} width={r * 2} height={r * 2} rx={r * 0.55} fill="#fff" stroke="#80A5DE" strokeWidth={2} />
              <path d={`M${-r * 0.45} ${r * 0.02}l${r * 0.3} ${r * 0.3} ${r * 0.6} ${-r * 0.62}`} fill="none" stroke={todoDone(n.ref) ? "#2C6CCB" : "#80A5DE"} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
            </>
          ) : (
            <circle r={r} fill={COLORS[n.kind] ?? COLORS.recommend} stroke={n.kind === "info" ? "#80A5DE" : "#fff"} strokeWidth={n.kind === "info" ? 2 : 1.5}
              style={isFocus ? { filter: "drop-shadow(0 0 7px rgba(44,108,203,.45))" } : undefined} />
          )}
          {on && <circle r={r + 8} fill="none" stroke={isNote ? ACCENT : "#1B2A4A"} strokeWidth={2} />}
          <text x={tx} y={ty} dominantBaseline="middle" fontSize={fs} strokeWidth={4 * k} className={styles.label + (isNote ? " " + styles.noteLabel : "")}>{short(n.label)}</text>
          {n.sub && <text x={tx} y={ty + fs * 1.15} dominantBaseline="middle" fontSize={fs2} strokeWidth={3 * k} className={styles.sub}>{short(n.ref?.action === "checklist" ? todoSub(n.ref) : n.sub, 22)}</text>}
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
    const showLabel = (l.kind === "path" || l.kind === "child") && l.label && !d;
    const t = l.kind === "child" ? 0.74 : 0.5, fs = 9.5 * k;
    const mx = a.x + (b.x - a.x) * t, my = a.y + (b.y - a.y) * t - fs * 0.95;
    const w = (l.label?.length ?? 0) * fs * 0.95 + 8 * k, h = fs + 5 * k;
    return (
      <g key={gen + ":" + l.s + ">" + l.t + i} className={delay >= 0 ? styles.fade : undefined} style={delay >= 0 ? { animationDelay: delay + 260 + "ms" } : undefined}>
        <line x1={q(a.x)} y1={q(a.y)} x2={q(b.x)} y2={q(b.y)} stroke={color} strokeWidth={width} strokeDasharray={l.kind === "evidence" ? "4 4" : undefined} />
        {showLabel && (
          <g>
            <rect x={q(mx - w / 2)} y={q(my - h / 2)} width={q(w)} height={q(h)} rx={q(4 * k)} className={styles.edgeLabelBg} />
            <text x={q(mx)} y={q(my)} textAnchor="middle" dominantBaseline="middle" fontSize={fs} className={styles.edgeLabel}>{l.label}</text>
          </g>
        )}
      </g>
    );
  }

  const crumbs = mode ? [data[mode].root, ...path.map((id) => findNode(data, mode, id)).filter((n): n is ExNode => !!n)] : [];
  const dockNote = dock?.type === "note" ? notes.find((n) => n.id === dock.id) : undefined;
  const dockProject = dock?.type === "project" ? projects.find((p) => p.id === dock.id) : undefined;
  const selNode = findNode(data, mode, sel);

  return (
    <>
      <div className="workspace">
        <section ref={(el) => { control.shellRef.current = el; }} className={"graph-shell" + (control.active && !control.locked ? " g-on" : "")} aria-label="진로 탐색 그래프">
          <div className={"graph-toolbar" + (mode && data[mode].lenses ? " has-lens" : "")}>
            <div className="crumbs">
              {!mode ? <span className="lm-crumb current">탐색 시작</span> : crumbs.map((n, i) => (
                <span key={n.id} style={{ display: "contents" }}>
                  {i > 0 && <span className="crumb-sep">›</span>}
                  {i === 0
                    ? <ModeCrumb mode={mode} current={crumbs.length === 1} onRoot={() => selectNode(n)} onMode={(m) => (m === mode ? selectNode(n) : chooseMode(m))} onReset={reset} />
                    : <button className={"lm-crumb" + (i === crumbs.length - 1 ? " current" : "")} onClick={() => selectNode(n)} aria-label={`${n.label}(으)로 이동`}>{n.label}</button>}
                </span>
              ))}
            </div>
            {/* 관점 5개를 버튼 하나로 (D098): 버튼이 줄바꿈되던 문제. 누르면 설명과 함께 고른다 */}
            {mode && data[mode].lenses && (
              <LensPicker
                lens={lens}
                has={(k) => !!data[mode].lenses?.[k]?.length}
                onPick={(k) => { setLens(k); setRankPage(0); setPath([]); setSel(null); setPostings(null); setMoved({}); }}
              />
            )}
            <div className="toolbar-actions">
              {/* '처음부터'는 경로 첫 칸(대학 진학 ▾)으로, '이전'은 경로 칸으로 (D108) */}
              {mode === "college" && path.length === 1 && uniTotal > UNI_STEP && (
                <button className="tool-btn ex-rank" disabled={revealing || loading} onClick={nextUnis} title="이 학과가 있는 다른 대학을 보여 줘요 (끝까지 보면 처음부터)">
                  <RankIcon />{uniPage + 1 < uniPages ? "다른 대학 보기" : "처음 대학부터"}
                  <small className="ex-left">{uniPage * UNI_STEP + 1}–{Math.min(uniTotal, (uniPage + 1) * UNI_STEP)} / {uniTotal}곳</small>
                </button>
              )}
              {mode && !path.length && !demo && lens === "similar" && raw.similar && (
                <>
                  {raw.similar.undo[mode] && (
                    <button className="tool-btn ex-undo" disabled={rerolling || revealing || loading} onClick={undoReroll} title="AI로 다시 추천하기 전 목록으로 돌아가요">
                      <UndoIcon />이전 추천으로
                    </button>
                  )}
                  <button className={"tool-btn ex-ai" + (rerolling ? " busy" : "")} disabled={rerolling || revealing || loading || raw.similar.left <= 0} onClick={reroll} aria-live="polite"
                    title={raw.similar.left > 0 ? `지금 보이는 곳을 빼고 AI 가 다시 골라요 · 오늘 ${raw.similar.left}번 남음` : "오늘은 다 썼어요 · 내일 다시 할 수 있어요"}>
                    <Icon name="sparkle" />
                    {rerolling ? <>추천 중<LoadingDots /></> : "AI로 다시 추천"}
                    {!rerolling && <small className="ex-left">{raw.similar.left}/{raw.similar.limit}</small>}
                  </button>
                </>
              )}
              {mode && !path.length && lens !== "similar" && rankTotal > RANK_STEP && (
                <button className="tool-btn ex-rank" disabled={revealing || loading} onClick={nextRank} title="다음 순위의 추천을 보여 줘요 (끝까지 보면 다시 1위부터)">
                  <RankIcon />{rankPage + 1 < rankPages ? "다음 순위" : "1위부터"}
                  <small className="ex-left">{rankPage * RANK_STEP + 1}–{Math.min(rankTotal, (rankPage + 1) * RANK_STEP)}위</small>
                </button>
              )}
              <LockButton c={control} inline />
            </div>
          </div>

          <div className="stage" ref={stage} style={revealing ? { pointerEvents: "none" } : undefined}>
            <svg ref={svgRef} className={styles.svg} viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="xMidYMid meet"
              role="group" aria-label="탐색 그래프" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
              onPointerCancel={(e) => { pts.current.delete(e.pointerId); pinch.current = null; drag.current = null; setDragPos(null); }}
              style={{ touchAction: control.active && !control.locked ? "none" : "pan-x pan-y" }}>
              <g className={styles.world + (instant ? " " + styles.instant : "")} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
                <g aria-hidden="true">
                  {STARS.links.map((l, i) => {
                    const a = STARS.nodes[+l.s.slice(2)], b = STARS.nodes[+l.t.slice(2)];
                    return <line key={i} x1={q(a.x)} y1={q(a.y)} x2={q(b.x)} y2={q(b.y)} stroke="rgba(128,165,222,.18)" strokeWidth={0.5} />;
                  })}
                  {STARS.nodes.map((s) => <circle key={s.id} cx={q(s.x)} cy={q(s.y)} r={s.r} fill={(s.tone ?? 0) > 0.8 ? "rgba(128,165,222,.38)" : "rgba(128,165,222,.2)"} />)}
                </g>
                {layout.links.map(renderLink)}
                {nodes.map(renderNode)}
              </g>
            </svg>
          </div>
          {mode && statusMsg && !loading && (
              <div className={styles.empty} role="status">
                <b>{mode === "college" ? "추천 학과" : "추천 직무"} 준비 중</b>{statusMsg}
                {!demo && <div style={{ marginTop: 10 }}><Link className="btn sm" href="/graph?demo=1">시연 모드로 예시 보기</Link></div>}
              </div>
            )}

          <div className={"loading" + (loading ? "" : " hidden")} aria-live="polite">
            <div>
              <div className="orbit"><i /><i /><i /></div>
              <h2>{demo ? "예시 데이터로 연결을 그리고 있어요." : "연결된 경험을 정리하고 있어요."}</h2>
              {/* 데이터는 이미 불러온 상태라, 하지 않는 일을 단계처럼 돌려 보여 주지 않는다 (D008) */}
              <p>{mode === "career" ? "내 프로젝트 기록과 이어진 직무·채용공고를 그래프로 펼쳐요." : "내 프로젝트 기록과 이어진 학과·대학을 그래프로 펼쳐요."}</p>
            </div>
          </div>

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

          <div className="legend">
            <span><i style={{ background: COLORS.recommend }} />추천 학과·직무</span>
            <span><i style={{ background: COLORS.target }} />{demo ? "추천 대학" : "개설 대학"}</span>
            <span><i style={{ background: COLORS.posting }} />채용공고</span>
            <span><i style={{ background: "#fff", border: "2px solid #80A5DE" }} />준비 정보</span>
            <span><i className="sq" />프로젝트</span>
            <span><i className="nt" />진로탐색 노트</span>
          </div>
          <GraphHint c={control} />
          <ZoomControls disabled={control.locked} onIn={() => zoomBy(1.3)} onOut={() => zoomBy(1 / 1.3)} onFit={() => { setInstant(false); fit(); }} />
        </section>

        <aside className="lm-panel" aria-live="polite">
          {dockNote ? (
            <NotePanel note={dockNote} projects={projects} onProject={openProject} />
          ) : dockProject ? (
            <ProjectPanel project={dockProject} notes={noteCount(dockProject.id)} onAdd={() => setAdding([dockProject.id])} />
          ) : !mode || !cur ? (
            <>
              <div className="panel-label">연결 그래프</div>
              <h2>어느 쪽이 궁금한가요?</h2>
              <p className="desc">대학 진학이나 취업을 고르면 내 프로젝트와 이어진 추천 학과·직무가 펼쳐져요.</p>
              <h3 className="section-title">내 프로젝트</h3>
              <ProjectRows ids={projects.map((p) => p.id)} projects={projects} noteCount={noteCount} onOpen={openProject} />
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

function ProjectRows({ ids, projects, noteCount, onOpen }: { ids: string[]; projects: GraphProject[]; noteCount: (pid: string) => number; onOpen: (pid: string) => void }) {
  const list = ids.map((id) => projects.find((p) => p.id === id)).filter((p): p is GraphProject => !!p);
  if (!list.length) return null;
  return (
    <div className="next-list">
      {list.map((p) => (
        <button key={p.id} className="next-btn" onClick={() => onOpen(p.id)}><i className="sq" />{p.title}<small>노트 {noteCount(p.id)}</small></button>
      ))}
    </div>
  );
}

function dot(kind: ExNode["kind"]) {
  if (kind === "info") return <i style={{ background: "#fff", border: "2px solid #80A5DE" }} />;
  return <i style={{ background: COLORS[kind] ?? COLORS.recommend }} />;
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
  const { scrapOf, readOnly } = useStudent();
  const demo = data.demo;
  if (node.kind === "posting" && node.posting) {
    const o = node.posting;
    return (
      <>
        <div className="panel-label">{demo ? "채용공고 (예시)" : o.source === "public" ? "채용공고 · 공공기관" : "채용공고 · 사람인"}</div>
        <h2>{o.company}</h2>
        <PostingBadges o={o} />
        <p className="desc">{o.title}</p>
        {demo ? <div className="panel-scrap"><button className="scrap-btn" disabled title="시연 모드에서는 스크랩할 수 없어요"><Icon name="star" /></button><span>시연 모드에서는 스크랩을 저장하지 않아요</span></div>
          : <PostingScrap node={node} jobLabel={data.career.children.find((j) => j.id === node.parentId)?.label} />}
        <PostingBody o={o} url={demo ? null : node.url ?? null} />
        {!demo && <button className="btn ghost pt-all" onClick={() => onPostings(node.parentId!, node.id)}>이 직무 공고 모두 보기</button>}
        <TodoList todoKey={"posting:" + node.id} defaults={o.checklist ?? CHECKLIST.posting} title="지원 체크리스트" />
        {demo ? <Notice type="mock" /> : <Notice type="job" />}
      </>
    );
  }
  const isJob = node.kind === "recommend" && mode === "career";
  const isMajor = node.kind === "recommend" && mode === "college";
  const isSchool = node.kind === "target";
  const kids = node.id === current.id ? childrenOf(data, mode, path) : [];
  const nextList = kids.filter((n) => n.kind !== "info");
  const infos = INFO_LEAVES[mode];
  const pids = node.kind === "info" || node.kind === "posting" ? [] : node.evidence;
  const scrap = scrapInput(node);
  const scrapped = scrap ? !!scrapOf(scrap.type, scrap.ref_id) : false;
  const kindLabel = { root: "탐색 시작", recommend: isMajor ? "추천 학과" : "추천 직무", target: demo ? "추천 대학" : "개설 대학", info: node.action === "checklist" ? "할 일" : "준비 정보", posting: demo ? "채용공고 (예시)" : "채용공고" }[node.kind];
  const nextTitle = node.kind === "root" ? (mode === "college" ? "추천 학과" : "추천 직무") : isMajor ? (demo ? "추천 대학" : "개설 대학") : isJob ? (demo ? "채용공고 (예시)" : "채용공고") : "다음 선택";
  return (
    <>
      <div className="panel-label">{kindLabel}</div>
      <h2>{node.label}</h2>
      <p className="desc">{node.desc || (node.kind === "info" ? node.sub + " · 이 단계에서 챙길 준비 항목이에요." : node.sub)}</p>

      {demo && node.kind !== "info" && <Notice type="mock" />}
      {!demo && (node.kind === "root" || node.kind === "recommend") && <Notice type="score" />}
      {isSchool && !demo && <AdmissionBox a={node.admission} />}
      {(isMajor || isSchool) && <Notice type="school" />}
      {!demo && node.url && (isSchool || node.kind === "recommend") && (
        <div className="panel-btns panel-link">
          <a className="btn sm" href={node.url} target="_blank" rel="noreferrer"><Icon name="link" />{isSchool ? "대학 홈페이지" : "커리어넷에서 자세히"}</a>
        </div>
      )}
      {statusMsg && node.kind === "root" && <div className={styles.statusBox}><b>추천 준비 중</b><br />{statusMsg}</div>}
      {demo && (isSchool || isJob) && (
        <div className="panel-scrap"><button className="scrap-btn" disabled title="시연 모드에서는 스크랩할 수 없어요"><Icon name="star" /></button><span>시연 모드에서는 스크랩을 저장하지 않아요</span></div>
      )}
      {scrap && (
        <div className="panel-scrap">
          {readOnly ? <button className="scrap-btn" disabled title="시연 모드에서는 스크랩할 수 없어요"><Icon name="star" /></button> : <ScrapButton input={scrap} />}
          <span>{readOnly ? "시연 모드에서는 저장하지 않아요" : scrapped ? "스크랩했어요" : "스크랩"}</span>
        </div>
      )}

      {node.score != null && (
        <div className="score-card">
          <div className="score-top"><b>{demo ? "연결도" : "일치도"} <em>{demo ? "샘플" : "점수표"}</em></b><span>{node.score}{demo ? "%" : ""}</span></div>
          <div className="bar"><i style={{ width: Math.min(100, node.score) + "%" }} /></div>
          {node.breadth != null && <p className="panel-hint" style={{ marginTop: 6 }}>넓이 {node.breadth} · 깊이 {node.depth} (각 50%)</p>}
        </div>
      )}
      {node.overlap && node.overlap.length > 0 ? (
        <>
          <h3 className="section-title">왜 추천했나요</h3>
          <Overlap items={node.overlap} what={isJob ? "직무" : "학과"} />
        </>
      ) : node.tags && node.tags.length > 0 && (
        <>
          <h3 className="section-title">{demo ? "강점 키워드" : "겹친 부분"}</h3>
          <div className="tags">{node.tags.map((t) => <span key={t} className="tag">{t}</span>)}</div>
        </>
      )}

      {node.id === current.id && (nextList.length > 0 || isJob || isMajor) && (
        <>
          <h3 className="section-title">{nextTitle}</h3>
          {nextList.length ? (
            <div className="next-list">
              {nextList.map((n) => (
                <button key={n.id} className="next-btn" onClick={() => onPick(n)}>{dot(n.kind)}{n.label}{n.sub && <small>{n.sub}</small>}</button>
              ))}
            </div>
          ) : (
            isJob && node.links?.length ? (
              <div className="next-list">
                {node.links.map((l) => (
                  <a key={l.url} className="next-btn" href={l.url} target="_blank" rel="noreferrer">{dot("posting")}{l.label}<small>새 창 · 최신 공고</small></a>
                ))}
              </div>
            ) : (
              <div className={styles.statusBox}>{isJob ? "이 직무의 공고를 아직 찾지 못했어요." : "이 학과의 개설 대학 정보가 아직 없어요."}</div>
            )
          )}
          {isJob && demo && <div className="panel-btns"><button className="btn sm primary" onClick={() => onPostings(node.id, null)}>채용공고 목록으로 이동</button></div>}
        </>
      )}

      {pids.length > 0 && (
        <>
          <h3 className="section-title">{node.kind === "root" ? "내 프로젝트" : "연결된 프로젝트"}</h3>
          <ProjectRows ids={pids} projects={projects} noteCount={noteCount} onOpen={onProject} />
        </>
      )}
      {(isSchool || isJob) && (
        <>
          <h3 className="section-title">준비 정보</h3>
          <div className="next-list">
            {infos.map((n) => <button key={n.id} className="next-btn" onClick={() => onPick(n)}>{dot(n.kind)}{n.label}<small>{n.sub}</small></button>)}
          </div>
        </>
      )}

      {node.kind === "info" && (
        <>
          <div className="panel-btns">
            {node.tpl && <button className="btn sm primary" onClick={() => onTemplate(node.tpl!)}><Icon name="file" />{node.tpl === "altform-dongguk-2027" ? "학교생활기록부 대체서식" : "프로젝트 포트폴리오"} 만들기</button>}
            <button className="btn sm" onClick={() => onPick(current)}>← {current.label}</button>
          </div>
          {!demo && current.kind === "target" && <SchoolLinks info={node} school={current} />}
          {node.tpl?.startsWith("altform") && <Notice type="form" />}
          {node.action === "checklist" && current.kind !== "root" && (
            <TodoList todoKey={(current.kind === "target" ? "university:" : "job:") + current.id}
              defaults={current.kind === "target" ? CHECKLIST.university : CHECKLIST.job} title={current.label} />
          )}
        </>
      )}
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
      <div className="tags" style={{ marginTop: 12 }}><span className="tag">자료 {project.record_count}개</span><span className="tag">진로탐색 노트 {notes}개</span></div>
      <div className="panel-btns">
        <button className="btn sm primary" onClick={onAdd}><Icon name="plus" />진로탐색 노트 추가</button>
        <Link className="btn sm" href={`/projects/${project.id}?tab=gnotes`}>프로젝트 관리</Link>
      </div>
      <p className="panel-hint">진로탐색 노트는 그래프 아래에 모여 있어요.</p>
    </>
  );
}

function NotePanel({ note, projects, onProject }: { note: GraphNote; projects: GraphProject[]; onProject: (pid: string) => void }) {
  return (
    <>
      <div className="panel-label">진로탐색 노트</div>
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

/** 추천 관점 고르기: 버튼 하나 + 펼치는 목록 (D098) */
function LensPicker({ lens, has, onPick }: { lens: LensKey; has: (k: LensKey) => boolean; onPick: (k: LensKey) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className="lens-pick" ref={box}>
      <button type="button" className={"tool-btn lens-pick-btn" + (open ? " active" : "")} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="lens-pick-k">관점</span>{LENS_LABEL[lens]}<Icon name="chevD" />
      </button>
      {open && (
        <div className="lens-pop" role="listbox" aria-label="추천 관점">
          {(Object.keys(LENS_LABEL) as LensKey[]).map((k) => {
            const ok = has(k);
            return (
              <button key={k} type="button" role="option" aria-selected={lens === k} disabled={!ok} className={"lens-opt" + (lens === k ? " on" : "")}
                onClick={() => { onPick(k); setOpen(false); }}>
                <b>{LENS_LABEL[k]}</b>
                <small>{ok ? LENS_HINT[k] : k === "deep" ? "지금 기록으로는 종합과 같아요. 한 프로젝트를 더 깊게 기록하면 달라져요." : "이 관점으로 겹치는 곳이 아직 없어요."}</small>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ───────── 채용공고 목록 (시연 모드에서만 데이터가 있다) ─────────

/** 채용공고 ★ (D016): 스크랩 화면의 '채용공고' 탭으로 모인다 */
function PostingScrap({ node, jobLabel }: { node: ExNode; jobLabel?: string }) {
  const { isScrapped, readOnly } = useStudent();
  const input = postingScrapInput(node, jobLabel);
  if (!input) return null;
  const on = isScrapped(input.type, input.ref_id);
  return (
    <div className="panel-scrap">
      <ScrapButton input={input} />
      <span>{readOnly ? "시연 모드에서는 저장하지 않아요" : on ? "스크랩했어요 · 스크랩 > 채용공고에서 볼 수 있어요" : "공고 스크랩"}</span>
    </div>
  );
}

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
                <TodoList todoKey={"posting:" + n.id} defaults={n.posting.checklist ?? CHECKLIST.posting} title="지원 체크리스트" />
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
              <span>{[t.altForm && t.altForm !== "없음" ? `대체서식 ${t.altForm}(참고)` : "", trackNote(t.note)].filter(Boolean).join(" · ")}</span>
              {t.page && <small title={t.page}>{pagesShort(t.page)}</small>}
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

// ───────── 경로 첫 칸: 대학 진학 ▾ / 취업 ▾ (D108) ─────────
//   누르면 길을 바꾸거나 탐색 시작 화면으로. 이 길 안쪽에 있으면 이름을 눌러 이 길 처음으로 돌아간다.
function ModeCrumb({ mode, current, onRoot, onMode, onReset }: { mode: Mode; current: boolean; onRoot: () => void; onMode: (m: Mode) => void; onReset: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc); };
  }, [open]);
  const label = mode === "college" ? "대학 진학" : "취업";
  return (
    <span className="mode-crumb" ref={box}>
      <button className={"lm-crumb mode-crumb-btn" + (current ? " current" : "")} aria-haspopup="menu" aria-expanded={open}
        onClick={() => (current ? setOpen((v) => !v) : onRoot())} title={current ? "길 바꾸기" : `${label} 처음으로`}>
        {label}
        <span className="mode-crumb-chev" role="presentation" onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}><Icon name="chevD" /></span>
      </button>
      {open && (
        <div className="mode-pop" role="menu" aria-label="탐색 길">
          {(["college", "career"] as const).map((m) => (
            <button key={m} role="menuitemradio" aria-checked={m === mode} className={"mode-opt" + (m === mode ? " on" : "")} onClick={() => { setOpen(false); onMode(m); }}>
              <span className="mode-opt-ico" aria-hidden="true">{m === "college" ? "🎓" : "💼"}</span>
              <span><b>{m === "college" ? "대학 진학" : "취업"}</b><small>{m === "college" ? "추천 학과 → 개설 대학" : "추천 직무 → 채용공고"}</small></span>
              {m === mode && <Icon name="check" />}
            </button>
          ))}
          <div className="mode-sep" />
          <button role="menuitem" className="mode-opt quiet" onClick={() => { setOpen(false); onReset(); }}>
            <span className="mode-opt-ico" aria-hidden="true">↺</span><span><b>탐색 시작 화면으로</b></span>
          </button>
        </div>
      )}
    </span>
  );
}

/** 순위 목록 + 아래 화살표: '다음 순위' (AI 가 아니라 점수 순서) */
function RankIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 3.5h6M2.5 7h6M2.5 10.5h4" />
      <path d="M12 3v9.5M9.8 10.3 12 12.5l2.2-2.2" />
    </svg>
  );
}
/** 되돌리기 화살표: '이전 추천으로' */
function UndoIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5.5 4 2.5 7l3 3" /><path d="M2.8 7h6.7a3.5 3.5 0 0 1 0 7H7.5" />
    </svg>
  );
}

// ───────── 왜 추천했나요: 겹친 칸을 문장으로 (D109) ─────────
//   "소프트웨어 프로토타입 ← 소프트웨어" 대신, 내 기록 키워드별로 묶어서 이 학과·직무가 보는 것과 어떻게 이어지는지
function Overlap({ items, what }: { items: { axis: string; via: string[] }[]; what: string }) {
  const groups = new Map<string, string[]>();
  const alone: string[] = [];
  for (const it of items) {
    if (!it.via.length) { alone.push(it.axis); continue; }
    const k = it.via.join(", ");
    groups.set(k, [...(groups.get(k) ?? []), it.axis]);
  }
  const q = (xs: string[]) => xs.map((x, i) => <span key={x}>{i > 0 && " · "}<b>{x}</b></span>);
  return (
    <ul className="why-list">
      {[...groups].map(([via, axes]) => (
        <li key={via}>
          내 기록의 <em>{via}</em>{hasBatchim(via) ? "이" : "가"} 이 {what}에서 중요하게 보는 {q(axes)}{josa(axes[axes.length - 1])} 이어져요.
        </li>
      ))}
      {alone.length > 0 && <li>이 {what}에서 중요하게 보는 {q(alone)}{josaObj(alone[alone.length - 1])} 내 기록에서도 다뤘어요.</li>}
    </ul>
  );
}
const hasBatchim = (w: string) => { const c = w.charCodeAt(w.length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0; };
const josa = (w: string) => (hasBatchim(w) ? "과" : "와");
const josaObj = (w: string) => (hasBatchim(w) ? "을" : "를");

/** "PDF 26, 27, 28, 72, 75, 89" → "PDF 26–28, 72, 75쪽 외 1곳" (긴 쪽 목록이 칸을 밀어내지 않게, D109) */
function pagesShort(page: string): string {
  const nums = [...page.matchAll(/\d+/g)].map((m) => Number(m[0]));
  if (nums.length < 3) return page;
  const runs: [number, number][] = [];
  for (const n of [...new Set(nums)].sort((a, b) => a - b)) {
    const last = runs[runs.length - 1];
    if (last && n === last[1] + 1) last[1] = n; else runs.push([n, n]);
  }
  const txt = runs.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`));
  return `PDF ${txt.slice(0, 3).join(", ")}쪽${txt.length > 3 ? ` 외 ${txt.length - 3}곳` : ""}`;
}
/** 추출 상태 메모는 학생 말로 */
function trackNote(note?: string | null): string {
  if (!note) return "";
  return note.replace(/한 번만 추출됨/g, "원문 확인 권장");
}

// ───────── 준비 정보 → 이 학교의 원문으로 (D110) ─────────
//   모집요강 확인·면접·전형 정보: 이 학교 모집요강 원문(없으면 대학 홈페이지)
//   대체서식: 대학 쪽 원문 + 참고용 동국대학교 2027 서식
function SchoolLinks({ info, school }: { info: ExNode; school: ExNode }) {
  const pdf = school.admission?.sourceUrl ?? null;
  const home = school.url ?? null;
  const short = school.label.replace(/\s.*$/, "");
  const links: { href: string; label: string; sub: string; primary?: boolean }[] = [];
  if (info.id === "doc-guide" || info.id === "doc-interview") {
    if (pdf) links.push({ href: pdf, label: `${short} 모집요강 원문`, sub: info.id === "doc-interview" ? "면접 여부·일정은 전형별 안내에서" : "전형 방법·제출 서류·일정", primary: true });
    if (home) links.push({ href: home, label: `${short} 홈페이지`, sub: pdf ? "입학처 공지도 함께 확인" : "모집요강을 아직 못 읽었어요 · 입학처에서 찾아요" });
  } else if (info.id === "doc-altform") {
    if (pdf) links.push({ href: pdf, label: `${short} 모집요강 원문`, sub: "대체서식을 받는지·양식이 따로 있는지" });
    else if (home) links.push({ href: home, label: `${short} 홈페이지`, sub: "입학처에서 대체서식 양식 확인" });
    links.push({ href: "/forms/dongguk-2027-altform.pdf", label: "동국대학교 2027 대체서식 (참고)", sub: "학교마다 양식이 달라요 · 예시로만" });
  }
  if (!links.length) return null;
  return (
    <div className="src-links">
      {links.map((l) => (
        <a key={l.href} className={"src-link" + (l.primary ? " primary" : "")} href={l.href} target="_blank" rel="noreferrer">
          <span className="src-ico" aria-hidden="true"><Icon name={l.href.endsWith(".pdf") || l.href.includes("pdf") ? "file" : "link"} /></span>
          <span className="src-t"><b>{l.label}</b><small>{l.sub}</small></span>
          <span className="src-go" aria-hidden="true"><Icon name="arrowR" /></span>
        </a>
      ))}
    </div>
  );
}
