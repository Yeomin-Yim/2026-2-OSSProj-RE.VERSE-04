"use client";

// 접었다 펴는 칸 (D087). 오른쪽 칸(할 일·태그)이 길어져서 — 머리 줄만 남기고 접을 수 있다.
// 접힘 상태는 칸마다 기억한다(이 브라우저). 프로젝트를 옮겨도 그대로라 칸이 열렸다 닫혔다 하지 않는다.
import { useId, useSyncExternalStore } from "react";

const mem = new Map<string, string>();
const subs = new Set<() => void>();
function read(key: string): string | null {
  if (mem.has(key)) return mem.get(key)!;
  try {
    const v = localStorage.getItem("rc.fold." + key);
    if (v !== null) mem.set(key, v);
    return v;
  } catch {
    return null;
  }
}

export function useFold(key: string, defaultOpen = true): [boolean, () => void] {
  const v = useSyncExternalStore(
    (cb) => { subs.add(cb); return () => { subs.delete(cb); }; },
    () => read(key),
    () => null, // 서버·첫 화면은 기본값 → 붙은 뒤 기억한 값
  );
  const open = v === null ? defaultOpen : v === "1";
  const toggle = () => {
    const next = open ? "0" : "1";
    mem.set(key, next);
    try { localStorage.setItem("rc.fold." + key, next); } catch { /* 저장 못 해도 이번 화면에서는 동작 */ }
    subs.forEach((f) => f());
  };
  return [open, toggle];
}

interface Props {
  id: string;
  title: string;
  /** 머리 줄 제목 옆 (개수·진행 막대) */
  meta?: React.ReactNode;
  /** 접혔을 때만 머리 줄에 보이는 미리 보기 한 줄 */
  peek?: React.ReactNode;
  /** 머리 줄 오른쪽 버튼 (예: + 추가). 펼쳐져 있을 때만 */
  action?: React.ReactNode;
  defaultOpen?: boolean;
  className?: string;
  children: React.ReactNode;
}

export function Fold({ id, title, meta, peek, action, defaultOpen = true, className, children }: Props) {
  const [open, toggle] = useFold(id, defaultOpen);
  const bodyId = useId();
  return (
    <section className={"fold" + (open ? " open" : "") + (className ? " " + className : "")}>
      <div className="fold-head">
        <button type="button" className="fold-btn" aria-expanded={open} aria-controls={bodyId} onClick={toggle}>
          <svg className="fold-chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2.8 7.7 6l-3.2 3.2" /></svg>
          <b>{title}</b>
          {meta}
          {!open && peek ? <span className="fold-peek">{peek}</span> : null}
        </button>
        {open && action}
      </div>
      <div className="fold-body" id={bodyId} inert={!open}>
        <div className="fold-inner">{children}</div>
      </div>
    </section>
  );
}
