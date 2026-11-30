"use client";

// 프로젝트 연결 그림 — 옵시디언 그래프 뷰처럼 (D090)
//   어두운 바탕 · 작은 회색 점(크기 = 자료 수) · 가는 선 · 점에 마우스를 올리면 그 점과 이웃만 밝게(보라), 나머지는 흐리게
//   점을 끌면 이어진 점들이 고무줄처럼 따라오고(물리 시뮬레이션), 휠로 커서 기준 확대, 확대할수록 이름이 또렷해진다.
// 버벅임 없이: SVG 대신 캔버스 한 장 + requestAnimationFrame. 움직일 게 없으면(식음·확대 끝·흐림 끝) 그리기를 멈춘다.
// 점 위치는 ref 에 두어 탭을 옮기거나 '약한 연결 보기'를 바꿔도 처음부터 다시 배치하지 않는다.

import { useEffect, useImperativeHandle, useRef } from "react";
import { pinchOf, type GraphControl } from "./GraphControls";

export interface OGNode { id: string; label: string; weight: number; done: boolean }
export interface OGLink { key: string; a: string; b: string; score: number; weak: boolean }
export type OGSelection = { type: "node"; id: string } | { type: "edge"; key: string } | { type: "group"; key: string; ids: string[] } | null;
export interface OGHandle { zoomBy: (f: number) => void; fit: () => void }

interface Props {
  nodes: OGNode[];
  links: OGLink[];
  selected: OGSelection;
  onSelect: (s: OGSelection) => void;
  ref?: React.Ref<OGHandle>;
  ariaLabel: string;
  /** 한 번 눌러야 휠·손가락 확대, 자물쇠면 고정 (D094) */
  control: GraphControl;
}

type SimNode = OGNode & { deg: number; x: number; y: number; vx: number; vy: number; r: number; fx: number | null; fy: number | null };
type View = { k: number; x: number; y: number };

const C = {
  node: "#8f8f96",
  nodeDone: "#a9a9b0",
  nodeHi: "#dadade",
  // 시그니처 코발트 블루(--primary). 어두운 바탕 위 선은 같은 색을 조금 밝혀서 잘 보이게 (D092)
  accent: "#2C6CCB",
  accentLine: "#5B93E6",
  link: "255,255,255",
  label: "220,221,222",
};
const MIN_K = 0.25, MAX_K = 4;
const radius = (w: number) => 3.2 + Math.sqrt(w) * 1.25;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function ObsidianGraph({ nodes, links, selected, onSelect, ref, ariaLabel, control }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  // 그리기에 쓰는 것은 모두 ref (리액트 다시 그리기와 무관하게 매 프레임 읽는다)
  const st = useRef({
    sim: new Map<string, SimNode>(),
    list: [] as SimNode[],
    links: [] as (OGLink & { s: SimNode; t: SimNode })[],
    maxScore: 1,
    alpha: 1,
    alphaTarget: 0,
    view: { k: 1, x: 0, y: 0 } as View,
    target: { k: 1, x: 0, y: 0 } as View,
    w: 0, h: 0, dpr: 1,
    hover: null as string | null,
    hoverEdge: null as string | null,
    fade: 0, // 0 = 모두 보통, 1 = 초점(이웃 강조)
    focus: null as Set<string> | null,
    focusCenter: null as string | null,
    selected: null as OGSelection,
    raf: 0,
    fitted: false,
    touched: false,
  });
  const onSelectRef = useRef(onSelect);
  const ctl = useRef(control);
  useEffect(() => { onSelectRef.current = onSelect; ctl.current = control; });
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; mx: number; my: number; view: View } | null>(null);

  // ───── 데이터 → 시뮬레이션 (이미 있는 점은 자리를 지킨다)
  useEffect(() => {
    const s = st.current;
    const old = s.sim;
    const sim = new Map<string, SimNode>();
    const golden = Math.PI * (3 - Math.sqrt(5));
    nodes.forEach((n, i) => {
      const prev = old.get(n.id);
      if (prev) { sim.set(n.id, { ...prev, ...n, r: radius(n.weight), deg: 0 }); return; }
      // 처음: 해바라기 씨 배치로 고르게 흩어 두고, 물리로 정리 (가운데서 피어나듯)
      const rr = 10 * Math.sqrt(i + 0.5), th = i * golden;
      sim.set(n.id, { ...n, deg: 0, x: rr * Math.cos(th), y: rr * Math.sin(th), vx: 0, vy: 0, r: radius(n.weight), fx: null, fy: null });
    });
    s.sim = sim;
    s.list = [...sim.values()];
    s.links = links.flatMap((l) => {
      const a = sim.get(l.a), b = sim.get(l.b);
      return a && b ? [{ ...l, s: a, t: b }] : [];
    });
    for (const l of s.links) { l.s.deg++; l.t.deg++; }
    s.maxScore = Math.max(0.0001, ...links.map((l) => l.score));
    s.alpha = Math.max(s.alpha, old.size ? 0.35 : 1);
    kick();
  }, [nodes, links]); // eslint-disable-line react-hooks/exhaustive-deps -- kick 은 ref 만 쓴다

  useEffect(() => { st.current.selected = selected; updateFocus(); kick(); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(ref, () => ({
    zoomBy(f) {
      const s = st.current;
      if (ctl.current.lockedRef.current) return;
      s.touched = true;
      const k = clamp(s.target.k * f, MIN_K, MAX_K);
      s.target = { k, x: s.target.x * (k / s.target.k), y: s.target.y * (k / s.target.k) };
      kick();
    },
    fit() { st.current.touched = false; fitView(true); kick(); },
  }));

  // ───── 물리 한 걸음 (d3-force 와 같은 방식: 밀어내기 · 선 스프링 · 가운데로 당기기 · 속도 감쇠)
  function tick() {
    const s = st.current, L = s.list, a = s.alpha;
    for (let i = 0; i < L.length; i++) {
      const p = L[i];
      for (let j = i + 1; j < L.length; j++) {
        const q = L[j];
        let dx = q.x - p.x, dy = q.y - p.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 1e-4) { dx = (Math.random() - 0.5) * 0.1; dy = (Math.random() - 0.5) * 0.1; d2 = dx * dx + dy * dy; }
        if (d2 > 160000) continue;
        const min = p.r + q.r + 6;
        const w = (420 * a) / Math.max(d2, min * min * 0.5);
        p.vx -= dx * w; p.vy -= dy * w; q.vx += dx * w; q.vy += dy * w;
      }
    }
    for (const l of s.links) {
      const dx = l.t.x + l.t.vx - l.s.x - l.s.vx, dy = l.t.y + l.t.vy - l.s.y - l.s.vy;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const rest = 70 - 28 * (l.score / s.maxScore) + (l.weak ? 30 : 0);
      const k = ((d - rest) / d) * a * (l.weak ? 0.12 : 0.45);
      l.t.vx -= dx * k * 0.5; l.t.vy -= dy * k * 0.5; l.s.vx += dx * k * 0.5; l.s.vy += dy * k * 0.5;
    }
    for (const p of L) {
      // 가운데로 당기기. 연결 없는 점은 더 세게 — 멀리 튕겨 나가지 않고 무리 둘레에 둥글게 머문다(옵시디언처럼)
      const gv = (p.deg ? 0.03 : 0.07) * a;
      p.vx -= p.x * gv; p.vy -= p.y * gv;
      if (p.fx !== null) { p.x = p.fx; p.y = p.fy!; p.vx = p.vy = 0; continue; }
      p.vx *= 0.58; p.vy *= 0.58;
      p.x += p.vx; p.y += p.vy;
    }
    s.alpha += (s.alphaTarget - s.alpha) * 0.03;
  }

  function bbox() {
    const L = st.current.list;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of L) { x0 = Math.min(x0, p.x - p.r); y0 = Math.min(y0, p.y - p.r); x1 = Math.max(x1, p.x + p.r); y1 = Math.max(y1, p.y + p.r + 14); }
    return L.length ? { x0, y0, x1, y1 } : null;
  }
  function fitView(animate: boolean) {
    const s = st.current, b = bbox();
    if (!b || !s.w) return;
    const k = clamp(Math.min((s.w - 80) / Math.max(1, b.x1 - b.x0), (s.h - 80) / Math.max(1, b.y1 - b.y0)), 0.4, 2.2);
    s.target = { k, x: -((b.x0 + b.x1) / 2) * k, y: -((b.y0 + b.y1) / 2) * k };
    if (!animate) s.view = { ...s.target };
  }

  function updateFocus() {
    const s = st.current;
    const sel = s.selected;
    const center = s.hover ?? (sel?.type === "node" ? sel.id : null);
    if (center) {
      const f = new Set([center]);
      for (const l of s.links) { if (l.a === center) f.add(l.b); if (l.b === center) f.add(l.a); }
      s.focus = f; s.focusCenter = center;
    } else if (sel?.type === "group" && !s.hoverEdge) {
      s.focus = new Set(sel.ids); s.focusCenter = null; // 줄기 전체를 밝힌다 (D093)
    } else if (s.hoverEdge || sel?.type === "edge") {
      const key = s.hoverEdge ?? (sel as { key: string }).key;
      const l = s.links.find((x) => x.key === key);
      s.focus = l ? new Set([l.a, l.b]) : null; s.focusCenter = null;
    } else if (s.fade < 0.01) {
      s.focus = null; s.focusCenter = null;
    }
  }

  // ───── 그리기
  function draw() {
    const s = st.current, cv = canvas.current;
    if (!cv || !s.w) return;
    const g = cv.getContext("2d")!;
    g.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
    g.clearRect(0, 0, s.w, s.h);
    const v = s.view;
    g.translate(s.w / 2 + v.x, s.h / 2 + v.y);
    g.scale(v.k, v.k);
    const F = s.focus, fade = s.fade;
    const sel = s.selected;
    const inF = (id: string) => !F || F.has(id);
    const edgeOn = (l: { a: string; b: string; key: string }) =>
      (s.focusCenter ? l.a === s.focusCenter || l.b === s.focusCenter : F ? F.has(l.a) && F.has(l.b) : false);

    // 선: 화면에서 늘 1px 안팎으로 보이게 확대 배율로 나눈다
    g.lineCap = "round";
    for (const l of s.links) {
      const rel = l.score / s.maxScore;
      const on = edgeOn(l) || (sel?.type === "edge" && sel.key === l.key) || s.hoverEdge === l.key;
      const base = l.weak ? 0.1 : 0.16 + 0.22 * rel;
      const alpha = on ? base + (0.85 - base) * fade : base * (1 - 0.75 * fade * (F ? 1 : 0));
      g.strokeStyle = on && fade > 0.02 ? hexA(C.accentLine, alpha) : `rgba(${C.link},${alpha})`;
      g.lineWidth = ((l.weak ? 0.8 : 1 + 1.4 * rel) * (on ? 1.4 : 1)) / Math.sqrt(v.k);
      if (l.weak) g.setLineDash([4 / v.k, 4 / v.k]); else g.setLineDash([]);
      g.beginPath(); g.moveTo(l.s.x, l.s.y); g.lineTo(l.t.x, l.t.y); g.stroke();
    }
    g.setLineDash([]);

    // 점
    for (const p of s.list) {
      const center = p.id === s.focusCenter || (sel?.type === "node" && sel.id === p.id) || (sel?.type === "group" && !s.focusCenter && sel.ids.includes(p.id));
      const near = F?.has(p.id);
      const dim = F && !near ? 1 - 0.78 * fade : 1;
      g.globalAlpha = dim;
      g.fillStyle = center ? C.accent : near && fade > 0.02 ? mix(p.done ? C.nodeDone : C.node, C.nodeHi, fade) : p.done ? C.nodeDone : C.node;
      g.beginPath(); g.arc(p.x, p.y, p.r * (center ? 1.15 : 1), 0, Math.PI * 2); g.fill();
      if (sel?.type === "node" && sel.id === p.id) {
        g.strokeStyle = hexA(C.accentLine, 0.7); g.lineWidth = 1.6 / v.k;
        g.beginPath(); g.arc(p.x, p.y, p.r * 1.15 + 4 / v.k, 0, Math.PI * 2); g.stroke();
      }
    }

    // 이름: 확대할수록 또렷하게. 초점(이웃)은 늘 보인다
    const zoomA = clamp((v.k - 0.7) / 0.5, 0, 1);
    const fs = 11 / Math.sqrt(v.k);
    g.font = `500 ${fs}px Pretendard, -apple-system, "Segoe UI", sans-serif`;
    g.textAlign = "center"; g.textBaseline = "top";
    for (const p of s.list) {
      const near = F?.has(p.id);
      let a = F ? (near ? Math.max(zoomA, fade) : zoomA * (1 - 0.85 * fade)) : zoomA;
      if (p.id === s.focusCenter) a = 1;
      if (a < 0.02) continue;
      g.globalAlpha = a;
      g.fillStyle = `rgb(${C.label})`;
      g.fillText(p.label.length > 16 ? p.label.slice(0, 15) + "…" : p.label, p.x, p.y + p.r + 4 / Math.sqrt(v.k));
    }
    g.globalAlpha = 1;

    // 고른 선: 가운데에 유사도
    if (sel?.type === "edge") {
      const l = s.links.find((x) => x.key === sel.key);
      if (l) {
        const mx = (l.s.x + l.t.x) / 2, my = (l.s.y + l.t.y) / 2, t = l.score.toFixed(2);
        const f2 = 11 / v.k;
        g.font = `700 ${f2}px Pretendard, sans-serif`;
        const w = g.measureText(t).width + 14 / v.k, h = 18 / v.k;
        g.fillStyle = C.accent;
        g.beginPath(); g.roundRect(mx - w / 2, my - h / 2, w, h, h / 2); g.fill();
        g.fillStyle = "#fff"; g.textBaseline = "middle";
        g.fillText(t, mx, my + 0.5 / v.k);
      }
    }
  }

  function frame() {
    const s = st.current;
    s.raf = 0;
    if (!s.w) return; // 숨겨진 동안(다른 탭)은 쉬고, 다시 보이면 크기 감지에서 이어 간다
    let busy = false;
    if (s.alpha > 0.004 || s.alphaTarget > 0) {
      const steps = s.alpha > 0.5 ? 2 : 1;
      for (let i = 0; i < steps; i++) tick();
      busy = true;
      if (!s.fitted && s.alpha < 0.25) { s.fitted = true; if (!s.touched) fitView(true); }
      else if (!s.fitted && !s.touched) fitView(false); // 피어나는 동안 화면에 맞춰 따라간다
    }
    // 확대·이동 부드럽게
    const v = s.view, t = s.target;
    const dk = t.k - v.k, dx = t.x - v.x, dy = t.y - v.y;
    if (Math.abs(dk) > 0.0005 || Math.abs(dx) > 0.2 || Math.abs(dy) > 0.2) {
      s.view = { k: v.k + dk * 0.22, x: v.x + dx * 0.22, y: v.y + dy * 0.22 };
      busy = true;
    } else s.view = { ...t };
    // 초점 흐림을 서서히
    const want = s.hover || s.hoverEdge || s.selected ? 1 : 0;
    if (Math.abs(want - s.fade) > 0.01) { s.fade += (want - s.fade) * 0.2; busy = true; updateFocus(); }
    else { s.fade = want; updateFocus(); }
    draw();
    if (busy) s.raf = requestAnimationFrame(frame);
  }
  function kick() {
    const s = st.current;
    if (!s.raf) s.raf = requestAnimationFrame(frame);
  }

  // ───── 크기 · 휠 · 정리
  useEffect(() => {
    const el = wrap.current!, cv = canvas.current!;
    const s = st.current;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { for (let i = 0; i < 300 && s.alpha > 0.004; i++) tick(); }
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth, h = el.clientHeight;
      s.w = w; s.h = h;
      if (!w) return;
      s.dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(w * s.dpr); cv.height = Math.round(h * s.dpr);
      cv.style.width = w + "px"; cv.style.height = h + "px";
      if (!s.fitted && reduce) { s.fitted = true; fitView(false); }
      draw();
      kick();
    });
    ro.observe(el);
    const onWheel = (e: WheelEvent) => {
      // 켜지지 않았으면 페이지가 평소처럼 스크롤되게 두고 안내만 (D094)
      if (!ctl.current.enabledRef.current) { ctl.current.nudge(); return; }
      e.preventDefault();
      s.touched = true;
      const rect = cv.getBoundingClientRect();
      const px = e.clientX - rect.left - s.w / 2, py = e.clientY - rect.top - s.h / 2;
      const t = s.target;
      const k = clamp(t.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), MIN_K, MAX_K);
      // 커서 아래 점이 그대로 있게
      s.target = { k, x: px - ((px - t.x) * k) / t.k, y: py - ((py - t.y) * k) / t.k };
      kick();
    };
    cv.addEventListener("wheel", onWheel, { passive: false });
    return () => { ro.disconnect(); cv.removeEventListener("wheel", onWheel); cancelAnimationFrame(s.raf); s.raf = 0; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ───── 포인터: 점 끌기 · 바탕 끌어 이동 · 누르기
  const drag = useRef<{ id: number; node: SimNode | null; sx: number; sy: number; vx: number; vy: number; moved: boolean } | null>(null);
  function toWorld(e: React.PointerEvent) {
    const s = st.current, rect = canvas.current!.getBoundingClientRect();
    return { x: (e.clientX - rect.left - s.w / 2 - s.view.x) / s.view.k, y: (e.clientY - rect.top - s.h / 2 - s.view.y) / s.view.k };
  }
  function hit(e: React.PointerEvent): { node?: SimNode; edge?: string } {
    const s = st.current, p = toWorld(e), slop = 4 / s.view.k;
    let best: SimNode | undefined, bd = Infinity;
    for (const n of s.list) {
      const d = Math.hypot(n.x - p.x, n.y - p.y);
      if (d < n.r + slop + 2 && d < bd) { best = n; bd = d; }
    }
    if (best) return { node: best };
    for (const l of s.links) {
      const ax = l.s.x, ay = l.s.y, bx = l.t.x, by = l.t.y;
      const t = clamp(((p.x - ax) * (bx - ax) + (p.y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1), 0, 1);
      if (Math.hypot(p.x - (ax + t * (bx - ax)), p.y - (ay + t * (by - ay))) < 5 / s.view.k) return { edge: l.key };
    }
    return {};
  }
  function local(e: React.PointerEvent) {
    const s = st.current, rect = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left - s.w / 2, y: e.clientY - rect.top - s.h / 2 };
  }
  function onDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0) return;
    ctl.current.activate();
    pts.current.set(e.pointerId, local(e));
    const s = st.current;
    // 두 손가락: 확대·축소로 바꾼다 (끌던 점은 놓는다)
    if (pts.current.size === 2) {
      const d = drag.current;
      if (d?.node) { d.node.fx = d.node.fy = null; s.alphaTarget = 0; }
      drag.current = null;
      if (!ctl.current.lockedRef.current) pinch.current = { ...pinchOf(pts.current), view: { ...s.target } };
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const h = hit(e);
    drag.current = { id: e.pointerId, node: h.node ?? null, sx: e.clientX, sy: e.clientY, vx: s.target.x, vy: s.target.y, moved: false };
    if (h.node) { h.node.fx = h.node.x; h.node.fy = h.node.y; }
  }
  function onMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const s = st.current, d = drag.current;
    if (pts.current.has(e.pointerId)) pts.current.set(e.pointerId, local(e));
    const pz = pinch.current;
    if (pz && pts.current.size === 2) {
      const now = pinchOf(pts.current);
      const k = clamp(pz.view.k * (now.d / pz.d), MIN_K, MAX_K);
      // 처음 손가락 가운데에 있던 곳이 지금 손가락 가운데에 오게
      s.target = { k, x: now.mx - ((pz.mx - pz.view.x) * k) / pz.view.k, y: now.my - ((pz.my - pz.view.y) * k) / pz.view.k };
      s.view = { ...s.target };
      s.touched = true;
      kick();
      return;
    }
    if (d && d.id === e.pointerId) {
      if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 4) d.moved = true;
      if (!d.moved) return;
      if (d.node) {
        const p = toWorld(e);
        d.node.fx = p.x; d.node.fy = p.y;
        s.alphaTarget = 0.25; s.alpha = Math.max(s.alpha, 0.25);
      } else {
        if (ctl.current.lockedRef.current) return; // 고정: 화면은 움직이지 않는다
        s.touched = true;
        s.target = { ...s.target, x: d.vx + e.clientX - d.sx, y: d.vy + e.clientY - d.sy };
        s.view = { ...s.target };
      }
      kick();
      return;
    }
    const h = hit(e);
    const hv = h.node?.id ?? null, he = hv ? null : h.edge ?? null;
    if (hv !== s.hover || he !== s.hoverEdge) {
      s.hover = hv; s.hoverEdge = he;
      e.currentTarget.style.cursor = hv || he ? "pointer" : "grab";
      updateFocus(); kick();
    }
  }
  function onUp(e: React.PointerEvent<HTMLCanvasElement>) {
    pts.current.delete(e.pointerId);
    if (pts.current.size < 2) pinch.current = null;
    const s = st.current, d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (d.node) { d.node.fx = null; d.node.fy = null; s.alphaTarget = 0; }
    if (!d.moved) {
      const h = hit(e);
      onSelectRef.current(h.node ? { type: "node", id: h.node.id } : h.edge ? { type: "edge", key: h.edge } : null);
    }
    kick();
  }
  function onLeave() {
    const s = st.current;
    if (drag.current) return;
    if (s.hover || s.hoverEdge) { s.hover = null; s.hoverEdge = null; updateFocus(); kick(); }
  }

  return (
    <div ref={wrap} className="og-stage">
      <canvas
        ref={canvas}
        role="img"
        aria-label={ariaLabel}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={(e) => { pts.current.delete(e.pointerId); pinch.current = null; const d = drag.current; if (d?.node) { d.node.fx = d.node.fy = null; st.current.alphaTarget = 0; } drag.current = null; }}
        onPointerLeave={onLeave}
        // 꺼져 있으면 손가락이 페이지를 스크롤하고, 켜지면 그래프가 손가락을 받는다
        style={{ cursor: "grab", touchAction: control.active && !control.locked ? "none" : "pan-x pan-y" }}
      />
    </div>
  );
}

function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}
function mix(h1: string, h2: string, t: number) {
  const a = parseInt(h1.slice(1), 16), b = parseInt(h2.slice(1), 16);
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}
