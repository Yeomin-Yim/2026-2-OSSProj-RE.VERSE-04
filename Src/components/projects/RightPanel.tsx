"use client";

// 오른쪽: 마스코트가 이 프로젝트에 필요한 것을 하나씩 말한다 (D040, 사람 지시 — 보고서 같은 '보완 제안'은 안 읽힌다).
// 질문은 기록 확인 7항목 중 빈 것만, 한 번에 하나씩 보여 주고 최대 2개까지 (설계 원칙). 그 자리에서 답하면 메모 기록으로 저장.
// 아래 '포트폴리오에 필요한 것' 7칸은 무엇이 확인됐고 무엇이 비었는지 보여 준다 (예전 '기록 확인').

import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { saveAnswer, updateProject } from "@/app/(app)/projects/actions";
import { Icon } from "@/components/ui/Icon";
import { Mascot } from "@/components/ui/Mascot";
import { Typewriter } from "@/components/ui/Typewriter";
import type { TagEdit } from "@/lib/core/projects/tagEdits";
import { ProjectTagsEditor, type TagNote } from "./ProjectTagsEditor";
import { TodoList, useStudent } from "@/components/student/StudentData";
import { Fold } from "@/components/ui/Fold";
import { useAction, useToast } from "@/components/ui/Toast";
import { CHECK_LABEL, CHECK_ORDER, type CheckKey } from "@/lib/core/index.ts";
import { ymd } from "./format";
import type { Checks, Guide, Overview, ProjectRow, RecordView, TagInfo } from "./types";

interface Props {
  project: ProjectRow;
  records: RecordView[];
  checks: Checks;
  guides: Guide[];
  /** 개요 탭의 경험 요소 (학생 저장 > AI). 칩을 누르면 이 문장을 먼저 보여 준다 (D062) */
  overview: Overview;
  onShowOverview: () => void;
  /** AI 개요를 만든 뒤 바뀐 자료 수. 있으면 마스코트가 먼저 다시 정리를 권한다 (D085) */
  overviewChanged?: number;
  /** 이 프로젝트의 태그와 문장 수. 칩 아래 '프로젝트 태그'로 보여 준다 (D070) */
  projectTags?: { code: string; count: number }[];
  tagInfo?: TagInfo;
  tagEdits?: TagEdit[];
  tagSuggestions?: string[];
  onEditProject: () => void;
  onAddNote: () => void;
  onShowFiles: () => void;
  /** 결과 칩을 누르면 결과 탭도 함께 연다 (D063) */
  onShowResult: () => void;
  /** 다른 프로젝트로 넘어가는 중이면 그 이름 (D065) */
  switchingTo?: string | null;
  /** 과목 수업·일반 활동 프로젝트: 역할·기간을 묻지 않는다 (D040) */
  classLike?: boolean;
}

/** 마스코트 말투 (반말, 짧게). 버튼 글자는 할 일 그대로 */
const SAY: Record<CheckKey, { say: string; cta: string }> = {
  period: { say: "이 프로젝트, 언제부터 언제까지 했어?", cta: "기간 적기" },
  role: { say: "여기서 네가 맡은 건 뭐였어? 한 줄이면 충분해.", cta: "한 줄 적기" },
  problem: { say: "왜 시작했는지 한 줄만 적어 줄래?", cta: "한 줄 적기" },
  process: { say: "어떻게 해 나갔는지 한 줄만 남겨 줘!", cta: "한 줄 적기" },
  result: { say: "결과 탭이 아직 비어 있어. 완성한 결과물을 올리거나, 올린 자료 ⋮에서 '결과물로 표시'해 줘.", cta: "자료 올리기" },
  evidence: { say: "그때 사진이나 자료가 있으면 올려 줘. 포트폴리오 증빙이 돼.", cta: "자료 올리기" },
  reflection: { say: "끝나고 배운 점, 한 줄만!", cta: "한 줄 적기" },
};

const PLACEHOLDER: Partial<Record<CheckKey, string>> = {
  role: "예: 설문 문항을 만들고 결과를 정리했어요",
  problem: "예: 친구들이 비건 식당을 찾기 어려워해서",
  process: "예: 인터뷰 3번 → 지도 시안 → 피드백 받고 수정",
  result: "결과물이나 달라진 점",
  reflection: "예: 사람마다 불편이 달라서 직접 묻는 게 중요했다",
};

export function RightPanel(props: Props) {
  const { project, records, checks, guides } = props;
  const toast = useToast();
  const { pending, run } = useAction();
  const [at, setAt] = useState(0); // 지금 말하는 제안 (guides 는 최대 2개)
  const [answering, setAnswering] = useState<CheckKey | null>(null);
  const [text, setText] = useState("");
  /** 칩을 눌러 보고 있는 항목 (이미 정리·답한 글이 있을 때) */
  const [viewing, setViewing] = useState<CheckKey | null>(null);
  /** 태그를 고친 뒤 마스코트가 하는 말 (D072) */
  const [tagNote, setTagNote] = useState<TagNote | null>(null);

  const answerOf = (key: CheckKey) => records.find((r) => r.answer_key === key) ?? null;
  // 기간은 묻기 전에 자료 날짜로 짐작해 본다: 학생은 '맞아'만 누르면 된다 (새 기록 노동을 줄인다)
  const dates = records.map((r) => r.recorded_at).filter(Boolean).sort();
  const guess = dates.length >= 2 ? { from: dates[0], to: dates[dates.length - 1] } : null;
  const md = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
  function acceptGuess() {
    if (!guess) return;
    run(
      () => updateProject(project.id, { title: project.title, topic: project.topic ?? "", start_date: project.start_date ?? guess.from, end_date: guess.to, status: project.status }),
      () => setAt(0),
    );
  }
  const filled = CHECK_ORDER.filter((k) => checks[k]).length;
  const todoKey = "project:" + project.id;
  const myTodos = useStudent().todos.filter((t) => t.key === todoKey);
  const todoTotal = myTodos.length;
  const todoDone = myTodos.filter((t) => t.done).length;
  const todoNext = myTodos.find((t) => !t.done);
  const g = guides[Math.min(at, guides.length - 1)];

  function save(key: CheckKey) {
    const value = text.trim();
    if (!value) return toast("한 줄만 적어 줘");
    run(
      () => saveAnswer(project.id, key, value, answerOf(key)?.id ?? null),
      () => { setAnswering(null); setText(""); setAt(0); },
    );
  }

  function act(key: CheckKey) {
    const action = guides.find((x) => x.key === key)?.action ?? (key === "period" ? "edit" : key === "evidence" || key === "result" ? "upload" : "answer");
    if (action === "edit") return props.onEditProject();
    if (action === "upload") return props.onAddNote();
    setText(answerOf(key)?.raw_text ?? "");
    setAnswering(key);
  }

  /** 칩에 보여 줄 글: 개요(학생 저장 > AI) → 내가 직접 적은 답. 없으면 null (D062) */
  function summaryOf(key: CheckKey): { text: string; from: "overview" | "answer" } | null {
    const o = key in props.overview ? props.overview[key as keyof Overview].trim() : "";
    if (o) return { text: o, from: "overview" };
    const a = answerOf(key)?.raw_text.trim();
    return a ? { text: a, from: "answer" } : null;
  }

  function onChip(key: CheckKey) {
    setAnswering(null);
    setTagNote(null);
    // 기간·증빙도 먼저 보여 준다. 기간이 비었으면 볼 게 없으니 바로 입력 (D063)
    if (key === "period") return project.start_date ? setViewing("period") : (setViewing(null), props.onEditProject());
    if (key === "evidence") { props.onShowFiles(); return setViewing("evidence"); }
    // 결과는 결과 탭과 같은 기준(결과물로 표시된 자료). 비었으면 무엇을 하면 되는지 말해 준다 (D069)
    if (key === "result") { props.onShowResult(); return setViewing("result"); }
    // 이미 정리됐거나 기록에서 확인된 항목은 다시 쓰게 하지 않고 보여 준다. 빈 항목만 바로 적기
    if (summaryOf(key) || checks[key]) return setViewing(key);
    setViewing(null);
    act(key);
  }

  // 바뀐 자료가 있으면 빈 항목을 묻기 전에 다시 정리부터 — 다시 정리하면 빈 항목이 채워질 수 있다 (D085)
  const [staleSeen, setStaleSeen] = useState(false);
  const stale = !!props.overviewChanged && !staleSeen && !answering && !viewing && !tagNote;
  const periodGuess = !stale && g?.key === "period" && !answering && !viewing && guess;
  const view = viewing && viewing !== "period" && viewing !== "evidence" ? summaryOf(viewing) : null;
  const evidenceCount = records.filter((r) => r.has_file || !!r.url || r.kind === "photo").length;
  const say = props.switchingTo ? `${props.switchingTo} 기록 펼쳐 보는 중…`
    : answering ? `${CHECK_LABEL[answering]} — 짧게 적어도 괜찮아.`
    : tagNote ? tagNote.say
    : viewing === "period" ? `기간은 ${md(project.start_date!)}부터 ${project.end_date ? md(project.end_date) + "까지야." : "지금까지 진행 중이야."}`
    : viewing === "evidence" ? (evidenceCount ? `사진·파일·링크 자료 ${evidenceCount}개가 증빙이 돼. 자료 탭에 모아 뒀어.` : "사진·파일·링크 자료가 있으면 증빙이 돼. 하나 올려 줄래?")
    : viewing === "result" && !checks.result ? (view
      ? "결과는 이렇게 정리돼 있는데, 결과 탭에 올라간 결과물이 아직 없어. 올리거나 자료 ⋮에서 '결과물로 표시'해 줘."
      : SAY.result.say)
    : viewing ? (view
      ? view.from === "overview" ? `${CHECK_LABEL[viewing]}, 개요에 이렇게 정리돼 있어.` : `${CHECK_LABEL[viewing]}, 네가 이렇게 적어 뒀어.`
      : `기록에 ${CHECK_LABEL[viewing]} 이야기가 있어. 개요에서 AI로 정리하면 한 문장으로 모아 줄게.`)
    : periodGuess ? `자료를 보니 ${md(project.start_date ?? guess.from)}부터 ${md(guess.to)}까지 한 것 같아. 맞아?`
    : stale ? `새 자료 ${props.overviewChanged}개가 들어왔어. 개요를 AI로 다시 정리하면 반영돼.`
    : g ? SAY[g.key].say : "이 프로젝트는 포트폴리오에 쓸 준비가 됐어!";

  // 다른 프로젝트로 넘어가는 동안 위쪽(말풍선) 높이가 줄었다 늘었다 하지 않게, 넘어가기 직전 높이를 붙잡아 둔다 (D067)
  // 넘어간 뒤에 재면 이미 줄어든 높이라, 평소에 그린 직후마다 높이를 기억해 둔다
  const panelRef = useRef<HTMLDivElement>(null);
  const lastHeight = useRef(0);
  useLayoutEffect(() => {
    if (!props.switchingTo && panelRef.current) lastHeight.current = panelRef.current.offsetHeight;
  });
  // eslint-disable-next-line react-hooks/refs -- 넘어가는 동안만 직전 높이를 그대로 쓴다
  const holdStyle = props.switchingTo && lastHeight.current ? { minHeight: lastHeight.current } : undefined;

  // 말이 바뀔 때마다 말풍선만 처음부터 한 글자씩, 끝나면 버튼 (D064 · D066). 패널을 누르면 바로 끝까지
  const shownView = props.switchingTo ? null : view;
  const line = `${say}\u0000${shownView?.text ?? ""}`;
  const [typing, setTyping] = useState({ line, bubble: false, skip: false });
  if (typing.line !== line) setTyping({ line, bubble: false, skip: false });
  const typedAll = !props.switchingTo && (typing.skip || typing.bubble);
  const skipTyping = () => { if (!typedAll) setTyping((t) => ({ ...t, skip: true })); };

  // 과목·일반 활동은 '수업 기록을 모으는 곳'. 포트폴리오 항목(역할·문제…)을 묻는 건 말이 안 된다
  if (props.classLike) {
    return (
      <div ref={panelRef} style={holdStyle} className={"card panel mascot-panel" + (props.switchingTo ? " switching" : "")}>
        <div className="mascot-row">
          <Mascot />
          <div className="mascot-bubble" role="status" aria-live="polite">
            <Typewriter
              key={props.switchingTo ?? project.id}
              text={props.switchingTo ? say
                : `${project.title === "일반 활동" ? "학교생활·행사 기록을 모아 두는 곳이야." : `${project.title} 수업 기록 ${records.length}개를 모아 뒀어.`} 포트폴리오에는 팀·개인주제 프로젝트가 주로 들어가.`}
            />
          </div>
        </div>
        <p className="ready-period">팀·개인주제와 이어지는 수업 기록은 ⋮ 메뉴에서 그 프로젝트로 옮길 수 있어요.</p>
      </div>
    );
  }

  return (
    <div className={"card panel mascot-panel" + (props.switchingTo ? " switching" : "")} onClick={skipTyping}>
      {/* 말풍선 · 정리된 문장 · 버튼. 넘어가는 동안 이 부분 높이를 붙잡아 아래 칩이 위아래로 튀지 않게 (D067) */}
      <div ref={panelRef} style={holdStyle} className="mascot-top">
      <div className="mascot-row">
        <Mascot mood={!g && !answering ? "happy" : undefined} />
        <div className="mascot-bubble" role="status" aria-live="polite">
          <Typewriter key={line} text={say} skip={typing.skip} onDone={() => setTyping((t) => (t.line === line ? { ...t, bubble: true } : t))} />
        </div>
      </div>

      {tagNote && !answering ? (
        <div className={"mascot-btns" + (typedAll ? "" : " typing")}>
          {tagNote.undo && <button className="btn sm primary" onClick={() => { const u = tagNote.undo!; setTagNote(null); u(); }}>되돌리기</button>}
          <button className="btn sm ghost" onClick={() => setTagNote(null)}>닫기</button>
        </div>
      ) : viewing && !answering ? (
        <>
          {view && (
            <div className="mascot-view">
              {/* 저장된 글은 한 번에. 한 글자씩은 로봇 말풍선만 (D066) */}
              {view.text}
            </div>
          )}
          <div className={"mascot-btns" + (typedAll ? "" : " typing")}>
            {/* 창을 열거나 탭을 옮겨도 마스코트는 보던 말을 그대로 한다 (닫기를 눌러야 돌아간다) */}
            {viewing === "period" ? (
              <button className="btn sm primary" onClick={props.onEditProject}>수정</button>
            ) : viewing === "evidence" || (viewing === "result" && !checks.result) ? (
              <button className="btn sm primary" onClick={props.onAddNote}>자료 올리기</button>
            ) : view?.from === "answer" ? (
              <button className="btn sm primary" onClick={() => { setViewing(null); act(viewing); }}>고치기</button>
            ) : (
              <button className="btn sm primary" onClick={props.onShowOverview}>{view ? "개요에서 고치기" : "개요 탭 가기"}</button>
            )}
            <button className="btn sm ghost" onClick={() => setViewing(null)}>닫기</button>
          </div>
        </>
      ) : answering ? (
        <div className="mascot-answer">
          <textarea
            autoFocus
            value={text}
            placeholder={PLACEHOLDER[answering]}
            aria-label={CHECK_LABEL[answering]}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return; // 한글 조합 중 Enter 는 저장이 아니다
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(answering); }
              else if (e.key === "Escape") setAnswering(null);
            }}
          />
          <div className="mascot-btns">
            <button className="btn sm primary" disabled={pending} onClick={() => save(answering)}>{pending ? "저장 중…" : "저장"}</button>
            <button className="btn sm ghost" onClick={() => setAnswering(null)}>나중에</button>
          </div>
        </div>
      ) : stale ? (
        <div className={"mascot-btns" + (typedAll ? "" : " typing")}>
          <button className="btn sm primary" onClick={() => { setStaleSeen(true); props.onShowOverview(); }}>개요로 가기</button>
          <button className="btn sm ghost" onClick={() => setStaleSeen(true)}>나중에</button>
        </div>
      ) : periodGuess ? (
        <div className={"mascot-btns" + (typedAll ? "" : " typing")}>
          <button className="btn sm primary" disabled={pending} onClick={acceptGuess}>{pending ? "저장 중…" : "맞아"}</button>
          <button className="btn sm ghost" onClick={props.onEditProject}>고칠래</button>
          {guides.length > 1 && <button className="btn sm ghost" onClick={() => setAt((i) => (i + 1) % guides.length)}>다른 거</button>}
        </div>
      ) : g ? (
        <div className={"mascot-btns" + (typedAll ? "" : " typing")}>
          <button className="btn sm primary" onClick={() => act(g.key)}>{SAY[g.key].cta}</button>
          {guides.length > 1 && <button className="btn sm ghost" onClick={() => setAt((i) => (i + 1) % guides.length)}>다른 거</button>}
        </div>
      ) : (
        <div className={"mascot-btns" + (typedAll ? "" : " typing")}>
          <Link className="btn sm primary" href="/portfolio"><Icon name="file" />포트폴리오 만들기</Link>
        </div>
      )}

      </div>

      <div className="ready-head">
        <b>포트폴리오에 필요한 것</b>
        <small>{filled} / {CHECK_ORDER.length}</small>
      </div>
      <div className="ready-bar" aria-hidden="true"><i style={{ width: `${(filled / CHECK_ORDER.length) * 100}%` }} /></div>
      <div className="chips">
        {CHECK_ORDER.map((key) => (
          <button
            key={key}
            type="button"
            className={"chip" + (checks[key] ? " on" : "") + (viewing === key || answering === key ? " sel" : "")}
            title={checks[key] ? "기록에서 확인됐어요 · 눌러서 정리된 문장 보기" : "아직 없어요 · 눌러서 채우기"}
            aria-label={`${CHECK_LABEL[key]} ${checks[key] ? "확인됨" : "비어 있음, 눌러서 채우기"}`}
            onClick={() => onChip(key)}
          >
            {checks[key] ? "✓ " : "+ "}{CHECK_LABEL[key]}
          </button>
        ))}
      </div>
      {project.start_date && (
        <p className="ready-period">기간 {ymd(project.start_date)} ~ {project.end_date ? ymd(project.end_date) : "진행 중"}</p>
      )}

      {/* 이 프로젝트에서 해야 할 일 — 개요 탭에서 옮겨 옴. 어느 탭에서든 보인다 (D075) */}
      {/* 접을 수 있게, 많으면 5개만 (D087). 접으면 머리 줄에 다음 할 일 한 줄 */}
      <Fold
        id="ptodo"
        className="ptodo"
        title="할 일"
        meta={todoTotal ? (
          <span className={"todo-meter" + (todoDone === todoTotal ? " all" : "")} aria-label={`${todoTotal}개 중 ${todoDone}개 완료`}>
            <span className="todo-bar"><i style={{ width: `${(todoDone / todoTotal) * 100}%` }} /></span>
            <span className="todo-prog">{todoDone}/{todoTotal}</span>
          </span>
        ) : null}
        peek={todoNext ? todoNext.text : todoTotal ? "다 했어요" : null}
      >
        <TodoList todoKey={todoKey} bare limit={5} />
      </Fold>

      {/* 이 프로젝트 기록에서 잡힌 태그. 빼고 넣을 수 있고, 고치면 마스코트가 말한다 (D070 · D072) */}
      {props.projectTags && props.tagInfo && (
        <ProjectTagsEditor
          projectId={project.id}
          records={records}
          projectTags={props.projectTags}
          tagInfo={props.tagInfo}
          edits={props.tagEdits ?? []}
          suggestions={props.tagSuggestions ?? []}
          onNote={(n) => { setAnswering(null); setViewing(null); setTagNote(n); }}
        />
      )}
    </div>
  );
}
