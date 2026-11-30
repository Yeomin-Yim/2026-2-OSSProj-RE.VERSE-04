"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * 월 고르기 (브라우저 기본 달력 대신, 판단기록 D29): 누르면 연도 넘기기 + 12개월 칸이 뜬다.
 * value/onChange 는 input[type=month] 와 같은 "YYYY-MM" (빈 문자열 = 없음).
 */
export function MonthField({ value, onChange, label, placeholder = "선택 안 함", defaultOpen = false }: { value: string; onChange: (v: string) => void; label: string; placeholder?: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const now = new Date();
  const [year, setYear] = useState(() => Number(value.slice(0, 4)) || now.getFullYear());
  const box = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  // 달력은 body 에 띄운다(portal + fixed): 모달처럼 overflow 가 있는 상자 안에서도 잘리지 않게 (D055)
  const [pos, setPos] = useState<{ left: number; top: number; up: boolean } | null>(null);
  const place = useCallback(() => {
    if (!box.current) return;
    const r = box.current.getBoundingClientRect();
    const W = 248, H = pop.current?.offsetHeight ?? 250, gap = 6, edge = 8;
    const up = window.innerHeight - r.bottom < H + gap + edge && r.top > H + gap + edge;
    const left = Math.max(edge, Math.min(r.left, window.innerWidth - W - edge));
    setPos({ left, top: up ? r.top - gap - H : r.bottom + gap, up });
  }, []);
  const toggle = () => setOpen((o) => !o);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    // 실제 높이를 잰 뒤 한 번 더(날짜 지우기 줄 유무로 높이가 다르다)
    const id = requestAnimationFrame(place);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { cancelAnimationFrame(id); window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && !pop.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc, true); };
  }, [open]);

  const pick = (m: number) => { onChange(`${year}-${String(m).padStart(2, "0")}`); setOpen(false); };
  const shown = value ? `${Number(value.slice(0, 4))}년 ${Number(value.slice(5, 7))}월` : placeholder;
  const isNow = (m: number) => year === now.getFullYear() && m === now.getMonth() + 1;

  return (
    <div className="mf" ref={box}>
      <button type="button" className={"mf-btn" + (value ? "" : " empty")} aria-haspopup="dialog" aria-expanded={open} aria-label={`${label}: ${shown}`} onClick={toggle}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M3.5 9.5h17M8 3v4M16 3v4" /></svg>
        <span>{shown}</span>
      </button>
      {open && createPortal(
        <div ref={pop} className={"mf-pop float" + (pos?.up ? " up" : "")} role="dialog" aria-label={`${label} 고르기`}
          style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? "visible" : "hidden" }}>
          <div className="mf-year">
            <button type="button" aria-label="이전 해" onClick={() => setYear((y) => y - 1)}>‹</button>
            <b>{year}년</b>
            <button type="button" aria-label="다음 해" onClick={() => setYear((y) => y + 1)}>›</button>
          </div>
          <div className="mf-grid">
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => {
              const sel = value === `${year}-${String(m).padStart(2, "0")}`;
              return (
                <button key={m} type="button" className={(sel ? "sel " : "") + (isNow(m) ? "now" : "")} aria-pressed={sel} onClick={() => pick(m)}>{m}월</button>
              );
            })}
          </div>
          {value && <button type="button" className="mf-clear" onClick={() => { onChange(""); setOpen(false); }}>날짜 지우기</button>}
        </div>,
        document.body,
      )}
    </div>
  );
}
