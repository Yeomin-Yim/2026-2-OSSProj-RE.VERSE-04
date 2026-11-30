"use client";
// 로그인한 상태로 들어와도 처음엔 로고 인트로 (판단기록 D027·D030·D088).
// 봤는지는 짧은 쿠키로 기억하고(열려 있는 동안 계속 연장), 레이아웃(서버)이 이미 봤으면 play=false 로 그린다.
// play=false 여도 이 컴포넌트는 늘 있어야 한다 — 쿠키를 연장하는 일을 여기서 하니까.
// (예전엔 sessionStorage + 인라인 <script> 였는데, 화면 안 이동에서는 스크립트가 실행되지 않아 경고가 났다)
import { useEffect, useRef, useState } from "react";
import { INTRO_COOKIE_SET, INTRO_REFRESH_MS } from "@/lib/core/intro";

export function AppIntro({ play = true }: { play?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  // 재생 여부는 처음 그릴 때만 정한다 (화면이 다시 그려져 play 가 바뀌어도 재생 중인 인트로가 멈춰 덮개로 남지 않게)
  const [playing] = useState(play);
  const [gone, setGone] = useState(!play);

  // 열려 있는 동안 "봤음"을 연장: 새로고침에는 다시 안 뜨고, 닫았다 다시 오면 뜬다 (D088)
  useEffect(() => {
    const mark = () => { document.cookie = INTRO_COOKIE_SET; };
    mark();
    const timer = setInterval(mark, INTRO_REFRESH_MS);
    const onShow = () => { if (document.visibilityState === "visible") mark(); };
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("pagehide", mark);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onShow); window.removeEventListener("pagehide", mark); };
  }, []);

  useEffect(() => {
    if (!playing) return;
    const el = ref.current;
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t1 = setTimeout(() => el.classList.add("out"), reduced ? 250 : 1550);
    const t2 = setTimeout(() => setGone(true), reduced ? 500 : 2150);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [playing]);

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
