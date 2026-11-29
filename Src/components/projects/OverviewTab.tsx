"use client";

import { useState } from "react";
import { generateOverview, saveOverview } from "@/app/(app)/projects/actions";
import { Icon } from "@/components/ui/Icon";
import { useAction } from "@/components/ui/Toast";
import type { AiOverview, Overview, RecordView } from "./types";

const FIELDS: [keyof Overview, string][] = [
  ["role", "역할"], ["activity", "활동"], ["problem", "문제"],
  ["process", "과정"], ["result", "결과"], ["reflection", "회고"],
];

/**
 * '이 프로젝트 이야기' (D040, 예전 개요 탭): 경험 요소 6항목.
 * 기본은 읽기 모드(문단). '고치기'를 누르면 편집: 항목마다 AI 정리·근거 문장 확인 → 저장하면 학생 글(source=student)이 개요가 된다.
 * 아무것도 없으면 'AI로 정리하기' 버튼 하나.
 */
export function OverviewTab({ projectId, overview, ai, records, compact }: {
  projectId: string;
  overview: Overview;
  ai: AiOverview | null;
  records: RecordView[];
  /** 과목·일반 활동처럼 이야기로 정리하기 어려운 프로젝트: 비어 있으면 아무것도 보이지 않게 */
  compact?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const save = useAction();
  const gen = useAction();
  const [draft, setDraft] = useState(overview);
  // 서버 값이 바뀌면(AI 정리 직후 등) 아직 고치지 않은 화면만 새 값으로 맞춘다
  const [base, setBase] = useState(overview);
  if (base !== overview) {
    setBase(overview);
    if (FIELDS.every(([key]) => draft[key] === base[key])) setDraft(overview);
  }
  const dirty = FIELDS.some(([key]) => draft[key] !== overview[key]);
  // 학생이 아직 저장하지 않아 AI 글이 그대로 보이는 상태: 고치지 않아도 "확인하고 저장"할 수 있다
  const unconfirmed = !!ai && FIELDS.every(([key]) => overview[key] === (ai[key]?.text ?? ""));
  const set = (key: keyof Overview, value: string) => setDraft((d) => ({ ...d, [key]: value }));

  const sentence = new Map(records.flatMap((r) => r.sentences.map((s) => [s.sid, { text: s.text, title: r.title }] as const)));

  const shown = FIELDS.filter(([key]) => overview[key]?.trim());
  const hasAi = !!ai && FIELDS.some(([key]) => ai[key]?.text);

  // ───── 비어 있음: 버튼 하나
  if (!editing && !shown.length && !hasAi) {
    if (compact) return null;
    return (
      <section className="story empty">
        <div className="story-head"><h3>이 프로젝트 이야기</h3></div>
        {records.length ? (
          <>
            <p>자료 {records.length}개를 읽고 <b>역할 · 문제 · 과정 · 결과 · 회고</b>로 정리해 줄게요. 기록에 없는 내용은 쓰지 않아요.</p>
            <button className="btn primary" disabled={gen.pending} onClick={() => gen.run(() => generateOverview(projectId))}>
              <Icon name="rewrite" />{gen.pending ? "기록 읽는 중…" : "AI로 이야기 정리하기"}
            </button>
          </>
        ) : <p>자료를 올리면 이 프로젝트 이야기를 정리해 줄게요.</p>}
      </section>
    );
  }

  // ───── 읽기 모드
  if (!editing) {
    const view = shown.length ? overview : Object.fromEntries(FIELDS.map(([k]) => [k, ai?.[k]?.text ?? ""])) as Overview;
    return (
      <section className="story">
        <div className="story-head">
          <h3>이 프로젝트 이야기</h3>
          <span className="story-src">{unconfirmed || !shown.length ? "AI가 내 기록으로 정리" : "내가 확인한 글"}</span>
          <button className="btn sm ghost" onClick={() => { setDraft(shown.length ? overview : view); setEditing(true); }}><Icon name="pen" />고치기</button>
        </div>
        {view.activity?.trim() && (
          <div className="story-acts">{view.activity.split(/\s*[/·,]\s*/).filter(Boolean).map((a) => <span key={a}>{a}</span>)}</div>
        )}
        <dl className="story-body">
          {FIELDS.filter(([k]) => k !== "activity" && view[k]?.trim()).map(([k, label]) => (
            <div key={k}><dt>{label}</dt><dd>{view[k]}</dd></div>
          ))}
        </dl>
      </section>
    );
  }

  return (
    <section className="story editing">
      <div className="sec-head">
        <h3>이 프로젝트 이야기 고치기</h3>
        <button className="btn sm" disabled={gen.pending} onClick={() => gen.run(() => generateOverview(projectId))}>
          <Icon name="rewrite" />{gen.pending ? "기록 읽는 중…" : ai ? "AI로 다시 정리" : "AI로 정리하기"}
        </button>
      </div>
      <p className="hint" style={{ margin: "-4px 0 12px" }}>
        AI가 기록 문장을 근거로 정리해요. 근거를 확인하고 고쳐서 저장해 주세요. 기록에 없는 내용은 비워 둬요.
      </p>

      {FIELDS.map(([key, label]) => {
        const sug = ai?.[key];
        return (
          <div className="form-block" key={key}>
            <label>{label}</label>
            {key === "activity" ? (
              <input value={draft[key]} onChange={(e) => set(key, e.target.value)} placeholder="예: 인터뷰 / 지도 제작" />
            ) : (
              <textarea
                rows={2}
                value={draft[key]}
                onChange={(e) => set(key, e.target.value)}
                placeholder="기록에서 확인된 내용이 없어요. 직접 적어도 돼요."
              />
            )}
            {sug?.text && (
              <div className="ai-pick">
                {sug.text !== draft[key] && (
                  <div className="ai-pick-row">
                    <span><span className="badge-ai">AI 정리</span> {sug.text}</span>
                    <button className="btn sm" onClick={() => set(key, sug.text)}>이 글 쓰기</button>
                  </div>
                )}
                <details>
                  <summary>근거 문장 {sug.sids.length}개</summary>
                  <ul className="sent-list">
                    {sug.sids.map((sid) => (
                      <li key={sid}>
                        <span className="sid">{sid}</span>
                        <span>{sentence.get(sid)?.text ?? "(지금은 바뀌었거나 지워진 문장이에요)"}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              </div>
            )}
          </div>
        );
      })}

      <div className="modal-actions">
        <button className="btn" onClick={() => { setDraft(overview); setEditing(false); }}>취소</button>
        <button
          className="btn primary"
          disabled={save.pending}
          onClick={() => save.run(() => saveOverview(projectId, draft), () => setEditing(false))}
        >
          {save.pending ? "저장 중…" : "저장"}
        </button>
      </div>
    </section>
  );
}
