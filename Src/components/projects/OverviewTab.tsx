"use client";

import { useEffect, useState } from "react";
import { generateOverview, saveOverview } from "@/app/(app)/projects/actions";
import { LoadingDots } from "@/components/ui/LoadingDots";
import { Icon } from "@/components/ui/Icon";
import { useAction } from "@/components/ui/Toast";
import type { AiOverview, Overview, RecordView } from "./types";
import { isStudentFieldSid } from "@/lib/core/projects/studentFacts";

const same = (s: string) => s.normalize("NFC").replace(/[\s.,·!?~'"“”‘’()\-]/g, "");

const FIELDS: [keyof Overview, string][] = [
  // '활동'은 역할·과정과 겹쳐 뺐다 (D083). 저장 형식에는 남아 있다
  ["role", "역할"], ["problem", "문제"],
  ["process", "과정"], ["result", "결과"], ["reflection", "회고"],
];

/**
 * 개요 탭: 경험 요소 6항목.
 * AI 로 정리 → 항목마다 근거 문장 확인 → 고쳐서 저장. 저장하면 학생 글(source=student)이 개요가 된다.
 */
export function OverviewTab({ projectId, overview, ai, records, source = null, changed = 0 }: {
  projectId: string;
  /** AI 개요를 만든 뒤 바뀐 자료 수 (D085) */
  changed?: number;
  /** 화면 개요가 학생이 저장한 것('student')인지 AI 초안('ai')인지 (D084) */
  source?: "student" | "ai" | null;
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
  // AI 글이 하나도 없으면 확인할 것도 없다: 빈 6칸을 학생 개요로 저장하지 않게 (D081)
  const unconfirmed = source !== "student" && !!ai && FIELDS.some(([key]) => !!ai[key]?.text) && FIELDS.every(([key]) => overview[key] === (ai[key]?.text ?? ""));
  const [editKey, setEditKey] = useState<keyof Overview | null>(null);
  const [openKey, setOpenKey] = useState<keyof Overview | null>(null);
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
          {/* 버튼 3상태 (D085): 처음 → 파란 'AI로 정리하기' / 자료가 바뀜 → 파란 'AI 다시 정리' / 그대로 → 회색 'AI로 다시 정리' */}
          <button
            className={"btn sm" + (!ai || changed ? " primary" : "")}
            disabled={gen.pending}
            onClick={() => gen.run(() => generateOverview(projectId))}
          >
            <Icon name="rewrite" />{gen.pending ? <>기록 읽는 중<LoadingDots /></> : !ai ? "AI로 정리하기" : changed ? "AI 다시 정리" : "AI로 다시 정리"}
          </button>
        </div>
      </div>
      <p className="hint" style={{ margin: "-4px 0 12px" }}>
        {ai && changed > 0 && <span className="ov-changed">자료 {changed}개가 바뀌었어요 · 다시 정리하면 반영돼요. </span>}
        {source === "ai"
          ? <>지금 보이는 글은 <b className="ov-carry">AI 초안</b>이에요. 읽어 보고 고칠 곳을 고친 뒤 [확인하고 저장]을 누르면 내 개요가 되고, 다음 정리에도 이어져요.</>
          : <>AI가 기록 문장을 근거로 정리해요. <b className="ov-carry">내가 고쳐 저장한 글과 프로젝트 태그는 다음 정리에도 이어져요.</b> 기록에 없는 내용은 비워 둬요.</>}
      </p>

      {/* 평소엔 항목 이름 + 글만 — 문서처럼 읽힌다. AI 제안·근거는 작은 표시, 누르면 그 항목 아래에만 펼침 (D078) */}
      <div className="ov-doc">
        {FIELDS.map(([key, label]) => {
          const sug = ai?.[key];
          // 띄어쓰기·문장부호만 다른 건 같은 글로 본다 (쉼표 하나 차이로 'AI 제안'이 뜨지 않게)
          const differs = !!sug?.text && same(sug.text) !== same(draft[key]);
          // 칸마다 한 가지 기준 (D084): 저장한 적 없으면 'AI 초안', 저장했으면 다를 때 'AI 제안' · 같으면 '내 글 유지'
          const draftFromAi = source !== "student" && !!sug?.text && draft[key] === overview[key] && !differs;
          const kept = source === "student" && !!sug?.text && !differs;
          const open = openKey === key;
          return (
            <section className={"ov-field" + (editKey === key ? " editing" : "") + (open ? " open" : "")} key={key}>
              <div className="ov-field-head">
                <span className="ov-label">{label}</span>
                <span className="ov-meta">
                  {draftFromAi && <span className="ov-draft" title="AI가 기록을 읽고 쓴 초안이에요. 확인하고 저장하면 내 개요가 돼요.">AI 초안</span>}
                  {kept && <span className="ov-kept" title="AI로 다시 정리해도 내가 쓴 내용이 그대로 유지돼요">✓ 내 글 유지</span>}
                  {/* AI 가 정리했지만 이 항목은 근거가 없어 비운 경우: 고장이 아니라 기록에 없다는 뜻 (D080) */}
                  {ai && !sug?.text && !draft[key] && <span className="ov-kept" title="기록 문장에서 이 항목의 근거를 찾지 못해 AI가 비워 뒀어요. 직접 적거나 자료를 더 올려 주세요.">기록에서 근거를 못 찾았어요</span>}
                  {differs && (
                    <button type="button" className="ov-sug" aria-expanded={open} onClick={() => setOpenKey(open ? null : key)}>
                      AI 제안{sug!.sids.some(isStudentFieldSid) ? " · 내 글 바탕" : ""}
                    </button>
                  )}
                  {!!sug?.sids.length && (
                    <button type="button" className="ov-ev" aria-expanded={open} onClick={() => setOpenKey(open ? null : key)}>
                      근거 {sug!.sids.length}
                    </button>
                  )}
                </span>
              </div>

              {editKey === key ? (
                key === "activity" ? (
                  <input autoFocus className="ov-input" value={draft[key]} onChange={(e) => set(key, e.target.value)} onBlur={() => setEditKey(null)}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") setEditKey(null); }} placeholder="예: 인터뷰 / 지도 제작" />
                ) : (
                  <textarea
                    autoFocus
                    className="ov-input"
                    rows={Math.max(2, Math.ceil(draft[key].length / 70))}
                    value={draft[key]}
                    onChange={(e) => set(key, e.target.value)}
                    onBlur={() => setEditKey(null)}
                    onKeyDown={(e) => { if (e.key === "Escape") setEditKey(null); }}
                    placeholder="기록에서 확인된 내용이 없어요. 직접 적어도 돼요."
                  />
                )
              ) : (
                <button type="button" className={"ov-text" + (draft[key] ? "" : " empty") + (draft[key] !== overview[key] ? " changed" : "")} onClick={() => setEditKey(key)} title="눌러서 고치기">
                  {draft[key] || "비어 있어요 · 눌러서 적기"}
                  <span className="ov-pen" aria-hidden="true"><Icon name="rewrite" /></span>
                </button>
              )}

              {open && sug && (
                <div className="ov-panel">
                  {differs && (
                    <div className="ov-sug-row">
                      <p>{sug.text}</p>
                      <div className="ov-sug-btns">
                        <button className="btn sm primary" onClick={() => { set(key, sug.text); setOpenKey(null); }}>이 글로 바꾸기</button>
                      </div>
                    </div>
                  )}
                  {!!sug.sids.length && (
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
                              <span className="sid">{sentence.get(sid)?.title ?? sid}</span>
                              <span>{sentence.get(sid)?.text ?? "(지금은 바뀌었거나 지워진 문장이에요)"}</span>
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
