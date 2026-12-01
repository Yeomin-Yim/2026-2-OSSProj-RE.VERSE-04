"use client";

// 마스코트 채팅 (베타, D113): 오른쪽 아래 마스코트를 누르면 채팅 창이 열린다.
//   답은 내 프로젝트·기록·포트폴리오를 바탕으로. 화면을 바꾸는 제안은 [적용]을 눌러야 실행된다.
//   하루 대화 하나 · 질문 10개(서버가 센다). 대화는 화면을 옮겨도(같은 탭) 이어진다.

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { assistantChat, assistantCreateNote, assistantQuota } from "@/app/(app)/assistant/actions";
import { Icon } from "@/components/ui/Icon";
import { Mascot } from "@/components/ui/Mascot";
import type { AssistAction } from "@/lib/server/assistant/assistant";
import { RichText } from "./RichText";

type Msg = { role: "user" | "assistant"; text: string; actions?: (AssistAction & { state?: "done" | "skip" | "busy" })[]; typing?: boolean };
const TURNS = 10;

const SUGGEST: Record<string, string[]> = {
  "/portfolio": ["지금 프로젝트에서 내 역할을 더 구체적으로 써 줘", "이 프로젝트에서 강조하면 좋을 점이 뭐야?", "배운 점 칸을 어떻게 채우면 좋을까?"],
  "/graph": ["내 기록이랑 잘 맞는 학과를 설명해 줘", "추천된 직무를 준비하려면 뭘 기록하면 좋아?", "알아볼 것을 진로탐색 노트로 만들어 줘"],
  "/projects": ["이 프로젝트를 한 문장으로 소개해 줘", "기록이 부족한 부분이 어디야?", "다음 회고에 뭘 적으면 좋을까?"],
  "/": ["내 프로젝트들의 공통점이 뭐야?", "포트폴리오에 넣을 프로젝트를 골라 줘", "요즘 기록을 요약해 줘"],
};
const suggestFor = (path: string) => SUGGEST[Object.keys(SUGGEST).find((k) => k !== "/" && path.startsWith(k)) ?? "/"];
const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now()) + Math.random());

export function AssistantDock() {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [conv, setConv] = useState(newId);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const [usedConvs, setUsedConvs] = useState<string[]>([]);
  const [turnsLeft, setTurnsLeft] = useState(TURNS);
  const [err, setErr] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open || left !== null) return;
    // 하루 대화 하나 · 질문 10개 (D113): 질문 수는 서버가 센다. 오늘 이미 시작한 대화가 있으면 그 대화를 잇는다
    assistantQuota().then((q) => { setLeft(q.left); setUsedConvs(q.convs); if (q.convs[0]) setConv(q.convs[0]); setTurnsLeft(q.turnsLeft); }).catch(() => setLeft(0));
  }, [open, left]);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" }); }, [msgs, busy]);
  useEffect(() => { if (open) setTimeout(() => box.current?.focus(), 120); }, [open]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && open) setOpen(false); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open]);

  const started = usedConvs.includes(conv);
  const outOfConvs = left !== null && left <= 0 && !started;
  const outOfTurns = turnsLeft <= 0;

  async function send(text: string) {
    const q = text.trim();
    if (!q || busy || outOfConvs || outOfTurns) return;
    const history = [...msgs, { role: "user" as const, text: q }];
    setMsgs(history); setInput(""); setBusy(true); setErr(null);
    const projectId = document.body.dataset.rcProject || null;
    const variant = document.body.dataset.rcVariant === "detailed" ? "detailed" : document.body.dataset.rcVariant === "simple" ? "simple" : null;
    const template = document.body.dataset.rcTemplate === "altform" ? "altform" : document.body.dataset.rcTemplate === "portfolio" ? "portfolio" : null;
    const doc = document.body.dataset.rcDoc || null;
    const r = await assistantChat(conv, history.map(({ role, text }) => ({ role, text })), { path, projectId, variant, template, doc });
    setBusy(false);
    if (!r.ok) { setErr(r.message); setMsgs(history.slice(0, -1)); setInput(q); return; }
    setMsgs([...history, { role: "assistant", text: r.reply, actions: r.actions, typing: true }]);
    setLeft(r.left);
    setTurnsLeft(r.turnsLeft);
    if (!started) setUsedConvs((c) => [...c, conv]);
  }
  function mark(mi: number, ai: number, state: "done" | "skip" | "busy") {
    setMsgs((m) => m.map((x, i) => (i !== mi ? x : { ...x, actions: x.actions?.map((a, j) => (j === ai ? { ...a, state } : a)) })));
  }
  async function apply(mi: number, ai: number, a: AssistAction) {
    if (a.kind === "go") { mark(mi, ai, "done"); router.push(a.href); return; }
    if (a.kind === "profile") {
      const ok = window.dispatchEvent(new CustomEvent("rc:assistant-profile", { detail: { field: a.field, text: a.text }, cancelable: true })) === false;
      if (!ok) { setErr("포트폴리오 편집 화면에서만 표지·소개를 바꿀 수 있어요."); return; }
      mark(mi, ai, "done"); return;
    }
    if (a.kind === "alt") {
      const ok = window.dispatchEvent(new CustomEvent("rc:assistant-alt", { detail: { row: a.row, text: a.text }, cancelable: true })) === false;
      if (!ok) { setErr("대체서식 편집 화면에서만 활동내용을 바꿀 수 있어요."); return; }
      mark(mi, ai, "done"); return;
    }
    if (a.kind === "section") {
      // 포트폴리오 편집 화면이 받아서 그 칸에 넣는다 (저장도 화면이). 화면이 없으면 알린다
      const ok = window.dispatchEvent(new CustomEvent("rc:assistant-section", { detail: { pid: a.project_id, key: a.section, text: a.text }, cancelable: true })) === false;
      if (!ok) { setErr("포트폴리오 편집 화면에서만 칸을 바꿀 수 있어요."); return; }
      mark(mi, ai, "done"); return;
    }
    if (a.kind !== "note") return;
    mark(mi, ai, "busy");
    const r = await assistantCreateNote(a.title, a.body, a.project_id);
    if (!r.ok) { mark(mi, ai, undefined as never); setErr(r.message); return; }
    mark(mi, ai, "done");
    router.refresh();
  }

  return (
    <>
      <button className={"ast-fab" + (open ? " on" : "")} onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label={open ? "도우미 닫기" : "RE:Cord 도우미와 대화하기 (베타)"}>
        <span className="ast-fab-m"><Mascot size={46} /></span>
        {!open && <span className="ast-fab-tag">BETA</span>}
      </button>
      {open && (
        <section className="ast" role="dialog" aria-label="RE:Cord 도우미 (베타)">
          <header className="ast-head">
            <div className="ast-who">
              <b>RE:Cord 도우미</b><span className="ast-beta">BETA</span>
              <small>{left === null ? " " : `오늘 남은 질문 ${turnsLeft}/${TURNS}`}</small>
            </div>
            <button className="ast-x" onClick={() => setOpen(false)} aria-label="닫기"><Icon name="x" /></button>
          </header>

          <div className="ast-list" ref={list}>
            {msgs.length === 0 && (
              <div className="ast-hello">
                <p><b>안녕하세요!</b> 내 프로젝트·기록을 보고 같이 생각해 줄게요. 노트를 만들거나 포트폴리오 칸을 고치자고 하면, 바꿀 내용을 먼저 보여 드릴게요.</p>
                <div className="ast-chips">
                  {suggestFor(path).map((s) => <button key={s} onClick={() => send(s)} disabled={busy || outOfConvs}>{s}</button>)}
                </div>
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={"ast-msg " + m.role}>
                <div className="ast-bubble">
                  {m.role === "user" ? m.text
                    : m.typing ? <Typewriter text={m.text} onDone={() => setMsgs((all) => all.map((x, k) => (k === i ? { ...x, typing: false } : x)))} onTick={() => list.current?.scrollTo({ top: list.current.scrollHeight })} />
                    : <RichText text={m.text} />}
                </div>
                {!m.typing && m.actions?.map((a, j) => (
                  <div key={j} className={"ast-act" + (a.state === "done" ? " done" : a.state === "skip" ? " skip" : "")}>
                    <div className="ast-act-t">
                      <span className="ast-act-k">{a.kind === "note" ? "진로탐색 노트" : a.kind === "section" ? "포트폴리오 칸" : a.kind === "alt" ? `대체서식 ${a.row}행 활동내용` : a.kind === "profile" ? "표지 · 나의 소개" : "화면 이동"}</span>
                      <b>{a.kind === "note" ? a.title : a.label}</b>
                      {a.kind !== "go" && <p>{a.kind === "note" ? a.body : a.text}</p>}
                      {a.kind === "alt" && <small className="ast-act-n">{a.text.length} / 100자</small>}
                    </div>
                    {a.state === "done" ? <span className="ast-act-done"><Icon name="check" />적용했어요</span>
                      : a.state === "skip" ? <span className="ast-act-done">넘겼어요</span>
                      : (
                        <div className="ast-act-b">
                          <button className="btn sm" onClick={() => mark(i, j, "skip")} disabled={a.state === "busy"}>괜찮아요</button>
                          <button className="btn sm primary" onClick={() => apply(i, j, a)} disabled={a.state === "busy"}>{a.state === "busy" ? <span className="spinner" /> : a.kind === "go" ? "이동" : "적용"}</button>
                        </div>
                      )}
                  </div>
                ))}
              </div>
            ))}
            {busy && <div className="ast-msg assistant"><div className="ast-bubble ast-typing" aria-label="생각하는 중"><i /><i /><i /></div></div>}
            {err && <div className="ast-err" role="alert">{err}</div>}
          </div>

          <form className="ast-input" onSubmit={(e) => { e.preventDefault(); send(input); }}>
            {outOfConvs || outOfTurns ? <p className="ast-limit">오늘 질문 {TURNS}개를 다 썼어요. 내일 다시 이야기해요.</p>
              : (
                <>
                  <textarea ref={box} rows={1} value={input} placeholder="무엇이든 물어보세요" maxLength={1000}
                    onChange={(e) => { setInput(e.target.value); e.target.style.height = "auto"; e.target.style.height = Math.min(120, e.target.scrollHeight) + "px"; }}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(input); } }} />
                  <button type="submit" className="ast-send" disabled={busy || !input.trim()} aria-label="보내기"><Icon name="arrowR" /></button>
                </>
              )}
          </form>
        </section>
      )}
    </>
  );
}

/** 답을 한 글자씩 (실제 채팅처럼). 다 나오면 굵게·목록이 적용된 글로 바뀐다 (D115) */
function Typewriter({ text, onDone, onTick }: { text: string; onDone: () => void; onTick: () => void }) {
  const [n, setN] = useState(0);
  const done = useRef(onDone), tick = useRef(onTick);
  useEffect(() => { done.current = onDone; tick.current = onTick; });
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) { done.current(); return; }
    let i = 0, raf = 0, last = 0;
    // 긴 답도 3초 안팎에 끝나게: 한 번에 나오는 글자 수를 길이에 맞춘다
    const step = Math.max(1, Math.round(text.length / 110));
    const loop = (t: number) => {
      if (t - last > 22) { last = t; i = Math.min(text.length, i + step); setN(i); tick.current(); }
      if (i < text.length) raf = requestAnimationFrame(loop); else done.current();
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [text]);
  return <RichText text={text.slice(0, n)} />;
}
