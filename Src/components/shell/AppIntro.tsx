"use client";
// 로그인한 상태로 들어와도 처음엔 로고 인트로 (판단기록 D027·D030).
// 봤는지는 세션 쿠키로 기억하고, 레이아웃(서버)이 이미 봤으면 이 컴포넌트를 아예 그리지 않는다.
// (예전엔 sessionStorage + 인라인 <script> 였는데, 화면 안 이동에서는 스크립트가 실행되지 않아 경고가 났다)
import { useEffect, useRef, useState } from "react";
import { INTRO_COOKIE_SET } from "@/lib/core/intro";

export function AppIntro() {
  const ref = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    document.cookie = INTRO_COOKIE_SET;
    const el = ref.current;
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t1 = setTimeout(() => el.classList.add("out"), reduced ? 250 : 1550);
    const t2 = setTimeout(() => setGone(true), reduced ? 500 : 2150);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);

  if (gone) return null;
  return (
    <div ref={ref} className="rc-intro" aria-hidden="true">
      <div className="rc-intro-logo">
        <span className="lg-logo-in">
          <i className="lg-logo-sym" />
          <i className="lg-logo-word" />
        </span>
      </div>
    </div>
  );
}
