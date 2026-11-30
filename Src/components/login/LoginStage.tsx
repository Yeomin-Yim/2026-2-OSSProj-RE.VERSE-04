"use client";
// 로그인 = 한 장면 (판단기록 D023)
// 로고 등장 → 가운데 Cobalt Sprite + 커서 라벨 → 클릭하면 ^^ 인사, 왼쪽으로 비켜서며 폼 등장.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import CobaltSprite, { type SpriteControl } from "./CobaltSprite";
import { flipFrame, typed } from "@/lib/core/flip";
import { INTRO_COOKIE_SET, INTRO_REFRESH_MS } from "@/lib/core/intro";

type Phase = "intro" | "idle" | "greet" | "open";

const BG = "#14100E";
const SPRITE = "#1D3BEF";
const SCALE = 76; // 캡슐 크기: 화면 짧은 변 대비 (원본 Scale % 기준)
const FIT = 0.709; // CobaltSprite 와 같은 값: scale 100 일 때 짧은 변 대비 지름
// 캔버스는 화면 전체가 아니라 캡슐 둘레 정사각형만 (지름의 1.32배: 빛 번짐·둥실거림 여유). 셰이더가 계산할 픽셀이 확 준다 (D030)
const BOX = 1.32;
const INNER_SCALE = 100 / (FIT * BOX); // 정사각형 안에서 캡슐이 지름 = 한 변 / BOX
const ADVANCED = { grain: 0 }; // 정사각형 경계가 보이지 않게 필름 그레인은 끈다

const LABELS: [string, string][] = [["CLICK TO", "LOGIN"], ["클릭해서", "로그인"]];
const TOUCH_LABELS: [string, string][] = [["TAP TO", "LOGIN"], ["눌러서", "로그인"]];
const GREET = ["HELLO!", "RE:Cord에 오신 걸 환영해요"];

/** 장면마다 캡슐이 있을 자리 */
function placement(phase: Phase, narrow: boolean) {
  // 모바일: 폰마다 남는 높이가 제각각이라 폼과 겹친다 → 인사까지만 보이고 폼이 올라오면 제자리에서 작아지며 사라진다 (D028)
  if (phase === "open") return narrow ? { cx: 0.5, cy: 0.4, size: 0.82 } : { cx: 0.3, cy: 0.46, size: 0.8 };
  if (phase === "intro") return narrow ? { cx: 0.5, cy: 0.4, size: 0.86 } : { cx: 0.5, cy: 0.43, size: 0.86 };
  return narrow ? { cx: 0.5, cy: 0.4, size: 1 } : { cx: 0.5, cy: 0.43, size: 1 };
}

// back: 가입·비밀번호 찾기처럼 폼이 열린 채 들어오는 화면. 닫기(ESC)는 처음 장면 대신 그 주소로 (D048)
export function LoginStage({ children, initialOpen = false, retryLine, back }: { children: ReactNode; initialOpen?: boolean; retryLine?: string; back?: string }) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>(initialOpen ? "open" : "intro");
  const [narrow, setNarrow] = useState(false);
  const [touch, setTouch] = useState(false);
  const [bubble, setBubble] = useState<string>(initialOpen && retryLine ? retryLine : "");
  const rootRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const labelARef = useRef<HTMLSpanElement>(null);
  const labelBRef = useRef<HTMLSpanElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  // 캡슐은 캔버스 가운데 고정. 자리·크기는 캔버스 상자를 CSS transform 으로 옮긴다(셰이더 재계산 없음)
  const control = useRef<SpriteControl>({ cx: 0.5, cy: 0.5, size: 1, happy: false, shy: false, paused: !initialOpen });

  // 로그인 화면이 이미 인트로를 보여 주므로, 로그인 뒤 메인에서는 다시 보이지 않게 (D027)
  // 쿠키가 짧아서(D088) 로그인 화면에 오래 머물러도 끝나지 않게 연장한다 — 로그인 직후 인트로가 두 번 나오지 않게
  useEffect(() => {
    const mark = () => { document.cookie = INTRO_COOKIE_SET; };
    mark();
    const timer = setInterval(mark, INTRO_REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  // 화면 폭 · 터치 여부
  useEffect(() => {
    const mqN = window.matchMedia("(max-width: 820px)");
    const mqT = window.matchMedia("(pointer: coarse)");
    const sync = () => { setNarrow(mqN.matches); setTouch(mqT.matches); };
    sync();
    mqN.addEventListener("change", sync);
    mqT.addEventListener("change", sync);
    return () => { mqN.removeEventListener("change", sync); mqT.removeEventListener("change", sync); };
  }, []);

  // 캡슐 자리 → 셰이더 손잡이 + 로고·말풍선이 따라갈 CSS 변수
  useEffect(() => {
    const apply = () => {
      const el = rootRef.current;
      if (!el) return;
      const p = placement(phase, narrow);
      const unitR = (FIT * (SCALE / 100) * Math.min(window.innerWidth, window.innerHeight)) / 2; // size 1 일 때 반지름(px)
      const r = unitR * p.size;
      el.style.setProperty("--ss", `${(unitR * 2 * BOX).toFixed(1)}px`);
      el.style.setProperty("--sz", p.size.toFixed(3));
      el.style.setProperty("--sx", `${(p.cx * 100).toFixed(2)}vw`);
      el.style.setProperty("--sy", `${(p.cy * 100).toFixed(2)}vh`);
      el.style.setProperty("--sr", `${r.toFixed(1)}px`);
    };
    apply();
    window.addEventListener("resize", apply);
    // 안 보일 때는 셰이더를 멈춘다: 등장 중(투명), 모바일 폼 열림 뒤(사라짐) — 사라지는 0.5초는 기다린다
    let pauseT: ReturnType<typeof setTimeout> | undefined;
    if (phase === "intro") control.current.paused = true;
    else if (narrow && phase === "open") pauseT = setTimeout(() => { control.current.paused = true; }, 600);
    else control.current.paused = false;
    return () => { window.removeEventListener("resize", apply); if (pauseT) clearTimeout(pauseT); };
  }, [phase, narrow]);

  // 등장: 로고가 나타난 뒤 캡슐이 자리에 선다
  useEffect(() => {
    if (phase !== "intro") return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(() => setPhase("idle"), reduced ? 0 : 1900);
    return () => clearTimeout(t);
  }, [phase]);

  // 커서 라벨: 부드럽게 따라오고, 3초마다 영어 ↔ 한국어 점수판 전환. 기본 장면에서만 돈다 (D030)
  useEffect(() => {
    if (phase !== "idle") return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const labels = touch ? TOUCH_LABELS : LABELS;
    let idx = 0, flipStart = performance.now(), from = labels[0], to = labels[0];
    let tx = -999, ty = -999, x = -999, y = -999, seen = false;
    let raf = 0, last = performance.now();
    let lastA = "", lastB = "", lastTr = "";
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      tx = e.clientX; ty = e.clientY;
      if (!seen) { x = tx; y = ty; seen = true; }
    };
    const onOut = (e: PointerEvent) => { if (!e.relatedTarget) seen = false; };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerout", onOut, { passive: true });
    const timer = setInterval(() => {
      from = labels[idx]; idx = (idx + 1) % labels.length; to = labels[idx];
      flipStart = performance.now();
    }, 3000);
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const k = 1 - Math.exp(-dt / 0.07);
      x += (tx - x) * k; y += (ty - y) * k;
      const t = reduced ? 1 : Math.min(1, (now - flipStart) / 700);
      const a = labelARef.current, b = labelBRef.current, el = labelRef.current;
      // 바뀐 때만 DOM 을 건드린다 (매 프레임 글자를 다시 쓰면 레이아웃이 매번 다시 계산된다)
      if (a && b) {
        const ta = flipFrame(from[0], to[0], t, 11), tb = flipFrame(from[1], to[1], t, 29);
        if (ta !== lastA) { a.textContent = ta; lastA = ta; }
        if (tb !== lastB) { b.textContent = tb; lastB = tb; }
      }
      if (el && !touch) {
        const tr = `translate(${(x + 20).toFixed(1)}px, ${(y - 9).toFixed(1)}px)`;
        if (tr !== lastTr) { el.style.transform = tr; lastTr = tr; }
        const on = seen ? "1" : "0";
        if (el.dataset.on !== on) el.dataset.on = on;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf); clearInterval(timer);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerout", onOut);
    };
  }, [touch, phase]);

  // 말풍선: 한 줄씩 찍고 다음 줄
  const playLines = useCallback((lines: string[], done?: () => void) => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let i = 0, start = performance.now(), raf = 0, holdUntil = 0;
    const frame = (now: number) => {
      const line = lines[i];
      const shown = reduced ? line : typed(line, now - start);
      setBubble(shown);
      if (shown === line) {
        if (!holdUntil) holdUntil = now + (i === lines.length - 1 ? 0 : 650);
        if (now >= holdUntil) {
          if (i === lines.length - 1) { done?.(); return; }
          i++; start = now; holdUntil = 0;
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  // 인사말·^^ 눈은 폼이 열린 뒤에도 끝까지 이어져야 해서 장면 전환과 따로 관리한다
  const greetStop = useRef<() => void>(() => {});
  useEffect(() => () => greetStop.current(), []);

  const open = useCallback(() => {
    if (phase !== "idle") return;
    setPhase("greet");
    control.current.happy = true;
    greetStop.current();
    // 모바일은 폼이 올라오며 캐릭터가 사라지므로 한 줄만: 환영 인사, 끝까지 읽히게 조금 늦게 연다 (D028·D029)
    const stopLines = playLines(narrow ? GREET.slice(1) : GREET);
    const t1 = setTimeout(() => setPhase("open"), narrow ? 1800 : 1100);
    const t2 = setTimeout(() => { control.current.happy = false; }, 3400);
    greetStop.current = () => { stopLines(); clearTimeout(t1); clearTimeout(t2); };
  }, [phase, playLines, narrow]);

  // 폼이 열리면 첫 칸에 포커스, ESC 로 처음 장면
  useEffect(() => {
    if (phase !== "open") return;
    const t = setTimeout(() => formRef.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true }), initialOpen ? 0 : 700);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => { clearTimeout(t); window.removeEventListener("keydown", onKey); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const close = () => {
    if (back) { router.push(back); return; }
    greetStop.current();
    control.current.happy = false;
    control.current.shy = false;
    setBubble("");
    setPhase("idle");
  };

  // 비밀번호 입력 중에는 눈을 가늘게
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const sync = () => {
      const a = document.activeElement;
      control.current.shy = a instanceof HTMLInputElement && a.type === "password";
    };
    const out = () => setTimeout(sync, 0);
    form.addEventListener("focusin", sync);
    form.addEventListener("focusout", out);
    return () => { form.removeEventListener("focusin", sync); form.removeEventListener("focusout", out); };
  }, []);

  return (
    <div ref={rootRef} className={`lg-root is-${phase}${narrow ? " is-narrow" : ""}${touch ? " is-touch" : ""}${initialOpen ? " no-intro" : ""}`} style={{ background: BG }}>
      <div className="lg-sprite" aria-hidden="true">
        <CobaltSprite control={control} background={BG} spriteColor={SPRITE} scale={INNER_SCALE} follow="page" frost={5} float={12} advanced={ADVANCED} maxDpr={touch ? 1.5 : 2} style={{ position: "absolute", inset: 0 }} />
      </div>
      <div className="lg-vignette" aria-hidden="true" />

      <button type="button" className="lg-hit" onClick={open} aria-label="로그인 열기" tabIndex={phase === "idle" ? 0 : -1} />

      <div className="lg-logo" role="img" aria-label="RE:Cord">
        <span className="lg-logo-in">
          <i className="lg-logo-sym" />
          <i className="lg-logo-word" />
        </span>
      </div>

      <div className={`lg-bubble${bubble ? " on" : ""}`} aria-live="polite">{bubble}</div>

      <div ref={labelRef} className="lg-cursor" aria-hidden="true">
        <span ref={labelARef} className="dim">CLICK TO</span> <span ref={labelBRef}>LOGIN</span>
      </div>

      <div ref={formRef} className="lg-panel" aria-hidden={phase !== "open"} inert={phase !== "open" ? true : undefined}>
        <button type="button" className="lg-close" onClick={close} aria-label={back ? "로그인으로 돌아가기" : "처음 화면으로"}>ESC</button>
        {children}
      </div>
    </div>
  );
}
