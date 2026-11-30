"use client";

import { useEffect, useState } from "react";
import { generateOverview, saveOverview } from "@/app/(app)/projects/actions";
import { Icon } from "@/components/ui/Icon";
import { useAction } from "@/components/ui/Toast";
import { TodoList } from "@/components/student/StudentData";
import type { AiOverview, Overview, RecordView } from "./types";
import { isStudentFieldSid } from "@/lib/core/projects/studentFacts";

const FIELDS: [keyof Overview, string][] = [
  ["role", "역할"], ["activity", "활동"], ["problem", "문제"],
  ["process", "과정"], ["result", "결과"], ["reflection", "회고"],
];

/**
 * 개요 탭: 경험 요소 6항목.
 * AI 로 정리 → 항목마다 근거 문장 확인 → 고쳐서 저장. 저장하면 학생 글(source=student)이 개요가 된다.
 */
export function OverviewTab({ projectId, overview, ai, records }: {
  projectId: string;
  overview: Overview;
  ai: AiOverview | null;
  records: RecordView[];
}) {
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

  const doSave = () => { if ((dirty || unconfirmed) && !save.pending) save.run(() => saveOverview(projectId, draft)); };
  // Ctrl/⌘+S 로도 저장 (브라우저의 '페이지 저장' 대신)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && (dirty || unconfirmed)) { e.preventDefault(); doSave(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const sentence = new Map(records.flatMap((r) => r.sentences.map((s) => [s.sid, { text: s.text, title: r.title }] as const)));

  return (
    <>
      {/* 머리: 고친 내용이 생기면 AI 버튼 옆에 저장이 나타나고, 스크롤해도 위에 붙어 따라온다 (D074) */}
      <div className="sec-head ov-head">
        <h3>경험 요소</h3>
        <div className="ov-actions">
          {(dirty || unconfirmed) && (
            <span className="ov-save" key={dirty ? "dirty" : "confirm"}>
              {dirty && <span className="ov-dirty" aria-live="polite">저장 안 됨</span>}
              {dirty && <button className="btn sm ghost" onClick={() => setDraft(overview)}>되돌리기</button>}
              <button className="btn sm primary" disabled={save.pending} onClick={doSave}>
                {save.pending ? "저장 중…" : dirty ? "저장" : "확인하고 저장"}
              </button>
            </span>
          )}
          <button className="btn sm" disabled={gen.pending} onClick={() => gen.run(() => generateOverview(projectId))}>
            <Icon name="rewrite" />{gen.pending ? "기록 읽는 중…" : ai ? "AI로 다시 정리" : "AI로 정리하기"}
          </button>
        </div>
      </div>
      <p className="hint" style={{ margin: "-4px 0 12px" }}>
        AI가 기록 문장을 근거로 정리해요. <b className="ov-carry">내가 고쳐 저장한 글과 프로젝트 태그는 다음 정리에도 이어져요.</b> 기록에 없는 내용은 비워 둬요.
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
                {/* AI 가 학생 글을 그대로 이어받았으면 따로 고를 게 없다: 이어받았다는 것만 알린다 (D073) */}
                {sug.text === draft[key] && sug.sids.some(isStudentFieldSid) && (
                  <div className="ai-pick-row ai-kept">
                    <span><span className="badge-mine">내 글을 이어받았어요</span> 다시 정리해도 내가 쓴 내용이 그대로 유지돼요.</span>
                  </div>
                )}
                {sug.text !== draft[key] && (
                  <div className="ai-pick-row">
                    <span>
                      <span className="badge-ai">AI 정리</span>
                      {/* 학생이 쓴 글을 바탕으로 다듬었으면 그렇다고 알려 준다 (D073) */}
                      {sug.sids.some(isStudentFieldSid) && <span className="badge-mine">내 글을 바탕으로</span>}{" "}
                      {sug.text}
                    </span>
                    <button className="btn sm" onClick={() => set(key, sug.text)}>이 글 쓰기</button>
                  </div>
                )}
                <details>
                  <summary>근거 {sug.sids.length}개</summary>
                  <ul className="sent-list">
                    {sug.sids.map((sid) => (
                      <li key={sid}>
                        {isStudentFieldSid(sid) ? (
                          <>
                            <span className="sid sid-mine">내가 쓴 개요</span>
                            <span>{overview[key] || "(지금은 지운 글이에요)"}</span>
                          </>
                        ) : (
                          <>
                            <span className="sid">{sid}</span>
                            <span>{sentence.get(sid)?.text ?? "(지금은 바뀌었거나 지워진 문장이에요)"}</span>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              </div>
            )}
          </div>
        );
      })}

      <TodoList todoKey={"project:" + projectId} title="이 프로젝트에서 해야 할 일" />
    </>
  );
}
