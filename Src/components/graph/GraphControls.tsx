"use client";

// 그래프 두 개(진로 탐색 · 프로젝트 연결)가 같이 쓰는 조작 규칙 (D094)
//   · 그래프를 한 번 누르면 '켜짐' → 그때부터 휠(PC)·두 손가락(모바일)으로 확대·축소. 그래프 밖을 누르거나 Esc 면 꺼짐.
//     꺼져 있을 땐 휠·손가락이 평소처럼 페이지를 스크롤한다(그래프에 걸려 페이지가 안 내려가는 일 없게).
//   · 자물쇠: 지금 확대·위치 그대로 멈춘다. 휠·끌기·손가락·± 버튼이 그래프를 움직이지 않아 페이지 스크롤이 편하다.
//   · 오른쪽 아래 ± · 한눈에 보기 버튼 모양은 두 그래프가 같다.
import { useEffect, useRef, useState } from "react";

export interface GraphControl {
  active: boolean;
  locked: boolean;
  /** 휠·손가락으로 움직여도 되는지 (켜짐 && 안 잠김). 이벤트 처리기 안에서 읽는 용도 */
  enabledRef: React.RefObject<boolean>;
  lockedRef: React.RefObject<boolean>;
  activate: () => void;
  toggleLock: () => void;
  /** 꺼진 상태에서 휠을 굴렸을 때 잠깐 안내 */
  nudge: () => void;
  hint: string | null;
  shellRef: React.RefObject<HTMLElement | null>;
}

export function useGraphControl(): GraphControl {
  const shellRef = useRef<HTMLElement | null>(null);
  const [active, setActive] = useState(false);
  const [locked, setLocked] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const enabledRef = useRef(false);
  const lockedRef = useRef(false);
  const hintTimer = useRef(0);
  useEffect(() => { enabledRef.current = active && !locked; lockedRef.current = locked; }, [active, locked]);

  // 그래프 밖을 누르거나 Esc → 꺼짐
  useEffect(() => {
    if (!active) return;
    const out = (e: PointerEvent) => { if (!shellRef.current?.contains(e.target as Node)) setActive(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setActive(false); };
    document.addEventListener("pointerdown", out, true);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out, true); document.removeEventListener("keydown", esc); };
  }, [active]);
  useEffect(() => () => clearTimeout(hintTimer.current), []);

  const show = (text: string) => {
    setHint(text);
    clearTimeout(hintTimer.current);
    hintTimer.current = window.setTimeout(() => setHint(null), 1400);
  };
  return {
    active, locked, enabledRef, lockedRef, shellRef, hint,
    activate: () => { if (!lockedRef.current) { enabledRef.current = true; setActive(true); } },
    toggleLock: () => {
      const next = !lockedRef.current;
      lockedRef.current = next; enabledRef.current = false;
      setLocked(next); setActive(false);
      show(next ? "화면을 고정했어요" : "다시 움직일 수 있어요");
    },
    nudge: () => show(lockedRef.current ? "고정돼 있어요 · 자물쇠를 풀면 움직일 수 있어요" : "그래프를 한 번 누르면 확대·축소할 수 있어요"),
  };
}

const I = {
  plus: <path d="M8 3.5v9M3.5 8h9" />,
  minus: <path d="M3.5 8h9" />,
  // 한눈에 보기: 네 귀퉁이로 펼치는 화살표
  fit: <path d="M3 6.2V3h3.2M13 6.2V3H9.8M3 9.8V13h3.2M13 9.8V13H9.8" />,
};
const Svg = ({ d }: { d: React.ReactNode }) => (
  <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);

export function ZoomControls({ onIn, onOut, onFit, disabled }: { onIn: () => void; onOut: () => void; onFit: () => void; disabled?: boolean }) {
  return (
    <div className="zoom" aria-label="확대·축소">
      <button type="button" onClick={onIn} disabled={disabled} aria-label="확대" title="확대"><Svg d={I.plus} /></button>
      <button type="button" onClick={onOut} disabled={disabled} aria-label="축소" title="축소"><Svg d={I.minus} /></button>
      <button type="button" onClick={onFit} disabled={disabled} aria-label="한눈에 보기" title="한눈에 보기"><Svg d={I.fit} /></button>
    </div>
  );
}

/** 오른쪽 위 작은 자물쇠 (배경 투명). 잠기면 파랗게 */
export function LockButton({ c, inline = false }: { c: GraphControl; inline?: boolean }) {
  return (
    <button
      type="button"
      className={"g-lock" + (inline ? " g-lock-inline" : "") + (c.locked ? " on" : "")}
      aria-pressed={c.locked}
      aria-label={c.locked ? "그래프 고정 풀기" : "그래프를 지금 화면으로 고정"}
      title={c.locked ? "고정 풀기" : "지금 화면으로 고정 (스크롤이 편해져요)"}
      onClick={c.toggleLock}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3.2" y="7" width="9.6" height="6.6" rx="1.8" />
        <path className="g-lock-shackle" d={c.locked ? "M5.4 7V5.2a2.6 2.6 0 0 1 5.2 0V7" : "M5.4 7V5.2a2.6 2.6 0 0 1 5.1-.7"} />
      </svg>
    </button>
  );
}

export function GraphHint({ c }: { c: GraphControl }) {
  return <div className={"g-hint" + (c.hint ? " show" : "")} role="status" aria-live="polite">{c.hint}</div>;
}

/** 두 손가락 확대 계산: 처음 두 점 사이 거리 대비 지금 거리, 가운데 점 */
export function pinchOf(pts: Map<number, { x: number; y: number }>) {
  const [a, b] = [...pts.values()];
  return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
}
