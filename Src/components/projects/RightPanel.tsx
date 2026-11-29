"use client";

// 오른쪽: 마스코트가 이 프로젝트에 필요한 것을 하나씩 말한다 (D040, 사람 지시 — 보고서 같은 '보완 제안'은 안 읽힌다).
// 질문은 기록 확인 7항목 중 빈 것만, 한 번에 하나씩 보여 주고 최대 2개까지 (설계 원칙). 그 자리에서 답하면 메모 기록으로 저장.
// 아래 '포트폴리오에 필요한 것' 7칸은 무엇이 확인됐고 무엇이 비었는지 보여 준다 (예전 '기록 확인').

import { useState } from "react";
import Link from "next/link";
import { saveAnswer, updateProject } from "@/app/(app)/projects/actions";
import { Icon } from "@/components/ui/Icon";
import { Mascot } from "@/components/ui/Mascot";
import { useAction, useToast } from "@/components/ui/Toast";
import { CHECK_LABEL, CHECK_ORDER, type CheckKey } from "@/lib/core/index.ts";
import { ymd } from "./format";
import type { Checks, Guide, ProjectRow, RecordView, TagInfo } from "./types";

interface Props {
  project: ProjectRow;
  records: RecordView[];
  checks: Checks;
  guides: Guide[];
  /** 예전 호출과 맞추려고 남겨 둔 값 (태그는 이 칸에서 뺐다, D040) */
  projectTags?: { code: string; count: number }[];
  tagInfo?: TagInfo;
  onEditProject: () => void;
  onAddNote: () => void;
  onShowFiles: () => void;
  /** 과목 수업·일반 활동 프로젝트: 역할·기간을 묻지 않는다 (D040) */
  classLike?: boolean;
}

/** 마스코트 말투 (반말, 짧게). 버튼 글자는 할 일 그대로 */
const SAY: Record<CheckKey, { say: string; cta: string }> = {
  period: { say: "이 프로젝트, 언제부터 언제까지 했어?", cta: "기간 적기" },
  role: { say: "여기서 네가 맡은 건 뭐였어? 한 줄이면 충분해.", cta: "한 줄 적기" },
  problem: { say: "왜 시작했는지 한 줄만 적어 줄래?", cta: "한 줄 적기" },
  process: { say: "어떻게 해 나갔는지 한 줄만 남겨 줘!", cta: "한 줄 적기" },
  result: { say: "완성한 결과물 있으면 하나 올려 줘. 사진도 좋아.", cta: "자료 올리기" },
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

  function onChip(key: CheckKey) {
    if (key === "evidence") return props.onShowFiles();
    if (key === "period") return props.onEditProject();
    act(key);
  }

  const periodGuess = g?.key === "period" && !answering && guess;
  const say = answering ? `${CHECK_LABEL[answering]} — 짧게 적어도 괜찮아.`
    : periodGuess ? `자료를 보니 ${md(project.start_date ?? guess.from)}부터 ${md(guess.to)}까지 한 것 같아. 맞아?`
    : g ? SAY[g.key].say : "이 프로젝트는 포트폴리오에 쓸 준비가 됐어!";

  // 과목·일반 활동은 '수업 기록을 모으는 곳'. 포트폴리오 항목(역할·문제…)을 묻는 건 말이 안 된다
  if (props.classLike) {
    return (
      <div className="card panel mascot-panel">
        <div className="mascot-row">
          <Mascot />
          <div className="mascot-bubble">
            {project.title === "일반 활동" ? "학교생활·행사 기록을 모아 두는 곳이야." : `${project.title} 수업 기록 ${records.length}개를 모아 뒀어.`} 포트폴리오에는 팀·개인주제 프로젝트가 주로 들어가.
          </div>
        </div>
        <p className="ready-period">팀·개인주제와 이어지는 수업 기록은 ⋮ 메뉴에서 그 프로젝트로 옮길 수 있어요.</p>
      </div>
    );
  }

  return (
    <div className="card panel mascot-panel">
      <div className="mascot-row">
        <Mascot mood={!g && !answering ? "happy" : undefined} />
        <div className="mascot-bubble" role="status" aria-live="polite">{say}</div>
      </div>

      {answering ? (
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
      ) : periodGuess ? (
        <div className="mascot-btns">
          <button className="btn sm primary" disabled={pending} onClick={acceptGuess}>{pending ? "저장 중…" : "맞아"}</button>
          <button className="btn sm ghost" onClick={props.onEditProject}>고칠래</button>
          {guides.length > 1 && <button className="btn sm ghost" onClick={() => setAt((i) => (i + 1) % guides.length)}>다른 거</button>}
        </div>
      ) : g ? (
        <div className="mascot-btns">
          <button className="btn sm primary" onClick={() => act(g.key)}>{SAY[g.key].cta}</button>
          {guides.length > 1 && <button className="btn sm ghost" onClick={() => setAt((i) => (i + 1) % guides.length)}>다른 거</button>}
        </div>
      ) : (
        <div className="mascot-btns">
          <Link className="btn sm primary" href="/portfolio"><Icon name="file" />포트폴리오 만들기</Link>
        </div>
      )}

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
            className={"chip" + (checks[key] ? " on" : "")}
            title={checks[key] ? "기록에서 확인됐어요 · 눌러서 고치기" : "아직 없어요 · 눌러서 채우기"}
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
    </div>
  );
}
