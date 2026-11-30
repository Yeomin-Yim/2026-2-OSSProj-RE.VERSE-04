"use client";

// 프로젝트 태그: 보기 + 빼기·넣기·되살리기 (D072).
// 고친 결과는 마스코트가 말해 주고(onNote), 서버 응답을 기다리지 않고 화면에 먼저 반영한다.

import { useMemo, useRef, useState, useTransition } from "react";
import { addProjectTag, removeProjectTag, undoProjectTag } from "@/app/(app)/projects/actions";
import { Icon } from "@/components/ui/Icon";
import { Fold } from "@/components/ui/Fold";
import { codeForLabel, findEvidence, STUDENT_SID, type TagEdit } from "@/lib/core/projects/tagEdits";
import type { RecordView, TagInfo } from "./types";

export interface TagNote {
  say: string;
  /** 있으면 [되돌리기] 를 보여 준다 */
  undo?: () => void;
}

interface Props {
  projectId: string;
  records: RecordView[];
  projectTags: { code: string; count: number }[];
  tagInfo: TagInfo;
  edits: TagEdit[];
  suggestions: string[];
  onNote: (note: TagNote) => void;
}

const norm = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s+/g, "");

/** 펼쳤을 때 처음 보여 주는 태그 수 */
const TAG_LIMIT = 12;

export function ProjectTagsEditor({ projectId, records, projectTags, tagInfo, edits, suggestions, onNote }: Props) {
  const [, start] = useTransition();
  // 화면에 먼저 반영한 변경. 서버 값이 바뀌면(새로 그려지면) 비운다
  const serverKey = JSON.stringify([projectTags, edits]);
  const [local, setLocal] = useState({ key: serverKey, hidden: new Set<string>(), added: [] as { code: string; label: string; count: number }[], restored: new Set<string>() });
  if (local.key !== serverKey) setLocal({ key: serverKey, hidden: new Set(), added: [], restored: new Set() });
  const [leaving, setLeaving] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [showRemoved, setShowRemoved] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const mine = new Set(edits.filter((e) => e.added).map((e) => e.code));
  const labelOf = (code: string) => tagInfo[code]?.label ?? edits.find((e) => e.code === code)?.label ?? code.replace(/^K:/, "");

  const chips = [
    ...projectTags.filter((t) => tagInfo[t.code]?.label && !local.hidden.has(t.code)).sort((a, b) => b.count - a.count),
    ...local.added.filter((a) => !projectTags.some((t) => t.code === a.code)),
  ];
  const evidenceless = (code: string) => {
    const sids = records.flatMap((r) => r.tags.filter((t) => t.code === code).map((t) => t.sid));
    return sids.length > 0 && sids.every((s) => s === STUDENT_SID);
  };
  const removed = edits.filter((e) => e.removed && !local.restored.has(e.code));
  const present = new Set(chips.map((c) => c.code));
  const known = [...projectTags.map((t) => ({ code: t.code, label: labelOf(t.code) })), ...edits.map((e) => ({ code: e.code, label: labelOf(e.code) }))];

  // 제안: 입력한 말이 들어간 이름. 기록에서 나오는 것 먼저, 그다음 앞에서 맞는 것
  const options = useMemo(() => {
    const q = norm(query);
    if (!q) return [];
    const seen = new Set<string>();
    const list = suggestions
      .filter((s) => { const n = norm(s); if (seen.has(n) || !n.includes(q)) return false; seen.add(n); return true; })
      .map((label) => ({ label, count: findEvidence(records, label).length, starts: norm(label).startsWith(q) }))
      .filter((o) => !present.has(codeForLabel(o.label, known)))
      .sort((a, b) => Number(b.count > 0) - Number(a.count > 0) || Number(b.starts) - Number(a.starts) || b.count - a.count || a.label.length - b.label.length)
      .slice(0, 6);
    const exact = list.some((o) => norm(o.label) === q);
    const typed = query.trim();
    return exact || present.has(codeForLabel(typed, known)) ? list : [{ label: typed, count: findEvidence(records, typed).length, starts: true, fresh: true }, ...list].slice(0, 6);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, suggestions, records, serverKey]);

  function save(action: () => Promise<{ ok: boolean; message?: string }>, rollback: () => void) {
    start(async () => {
      try {
        const r = await action();
        if (!r.ok) { rollback(); onNote({ say: r.message || "저장하지 못했어. 잠깐 뒤에 다시 해 줄래?" }); }
      } catch {
        rollback();
        onNote({ say: "저장하지 못했어. 잠깐 뒤에 다시 해 줄래?" });
      }
    });
  }

  function remove(code: string) {
    const label = labelOf(code);
    setLeaving(code);
    // 빠지는 모습을 잠깐 보여 준 뒤 숨긴다
    setTimeout(() => {
      setLeaving(null);
      setLocal((l) => ({ ...l, hidden: new Set(l.hidden).add(code), added: l.added.filter((a) => a.code !== code) }));
    }, 160);
    const rollback = () => setLocal((l) => { const h = new Set(l.hidden); h.delete(code); return { ...l, hidden: h }; });
    save(() => (mine.has(code) || local.added.some((a) => a.code === code) ? undoProjectTag(projectId, code) : removeProjectTag(projectId, code)), rollback);
    onNote({
      say: `‘${label}’ 태그 뺐어. 연결 그래프랑 추천에서도 빠져.`,
      undo: () => {
        rollback();
        save(() => (mine.has(code) ? addProjectTag(projectId, code, label) : undoProjectTag(projectId, code)), () => {});
        onNote({ say: `‘${label}’ 다시 넣었어.` });
      },
    });
  }

  function add(label: string) {
    const name = label.trim();
    if (!name) return;
    const code = codeForLabel(name, known);
    const count = findEvidence(records, name).length;
    setQuery("");
    setAdding(false);
    if (present.has(code)) return onNote({ say: `‘${name}’은(는) 이미 있어.` });
    const wasRemoved = edits.some((e) => e.code === code && e.removed);
    setLocal((l) => ({ ...l, added: [...l.added, { code, label: name, count: count || 1 }], hidden: (() => { const h = new Set(l.hidden); h.delete(code); return h; })(), restored: wasRemoved ? new Set(l.restored).add(code) : l.restored }));
    const rollback = () => setLocal((l) => ({ ...l, added: l.added.filter((a) => a.code !== code) }));
    // 예전에 뺀 태그면 '뺌'만 지우면 원래 근거와 함께 돌아온다
    save(() => (wasRemoved ? undoProjectTag(projectId, code) : addProjectTag(projectId, code, name)), rollback);
    onNote({
      say: wasRemoved ? `‘${name}’ 다시 넣었어.`
        : count ? `‘${name}’ 넣었어. 기록에서 ${count}문장 찾아서 근거로 붙였어.`
        : `‘${name}’ 넣었어. 기록엔 안 나와서 네가 정한 태그로 둘게.`,
      undo: () => {
        rollback();
        save(() => (wasRemoved ? removeProjectTag(projectId, code) : undoProjectTag(projectId, code)), () => {});
        onNote({ say: "되돌렸어." });
      },
    });
  }

  function restore(code: string) {
    const label = labelOf(code);
    setLocal((l) => ({ ...l, restored: new Set(l.restored).add(code), added: [...l.added, { code, label, count: 0 }] }));
    save(() => undoProjectTag(projectId, code), () => setLocal((l) => { const r = new Set(l.restored); r.delete(code); return { ...l, restored: r, added: l.added.filter((a) => a.code !== code) }; }));
    onNote({ say: `‘${label}’ 다시 넣었어.` });
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setCursor((c) => Math.min(c + 1, options.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); add(options[cursor]?.label ?? query); }
    else if (e.key === "Escape") { setAdding(false); setQuery(""); }
  }

  return (
    // 많으면 처음 몇 개만, 나머지는 '+n 더 보기' (D087). 접으면 머리 줄에 위쪽 태그 3개만 미리 보기
    <Fold
      id="ptags"
      className="ptags"
      title="프로젝트 태그"
      meta={<span className="fold-count">{chips.length}</span>}
      peek={chips.length ? chips.slice(0, 3).map((t) => labelOf(t.code)).join(" · ") + (chips.length > 3 ? ` 외 ${chips.length - 3}` : "") : null}
      action={!adding && (
        <button type="button" className="pt-head-add" onClick={() => { setAdding(true); setQuery(""); }}>
          <Icon name="plus" />추가
        </button>
      )}
    >
      {adding && (
        <div className="pt-add-row">
          <input
            ref={inputRef}
            autoFocus
            className="pt-input"
            value={query}
            placeholder="넣을 태그 이름 (예: 백엔드)"
            aria-label="넣을 태그 이름"
            aria-autocomplete="list"
            aria-controls="pt-options"
            maxLength={30}
            onChange={(e) => { setQuery(e.target.value); setCursor(0); }}
            onKeyDown={onKey}
            onBlur={() => { if (!query.trim()) setAdding(false); }}
          />
          <button type="button" className="pt-cancel" onMouseDown={(e) => e.preventDefault()} onClick={() => { setAdding(false); setQuery(""); }}>취소</button>
          {/* 제안: 입력칸 바로 아래, 칸 너비 그대로 */}
          {options.length > 0 && (
            <div className="pt-pop" role="listbox" id="pt-options">
              {options.map((o, i) => (
                <button
                  key={o.label + i}
                  type="button"
                  role="option"
                  aria-selected={i === cursor}
                  className={"pt-opt" + (i === cursor ? " on" : "")}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => add(o.label)}
                >
                  <span className="pt-opt-l">{"fresh" in o ? <><em>새 태그</em>{o.label}</> : o.label}</span>
                  <span className={"pt-opt-m" + (o.count ? " has" : "")}>{o.count ? `기록 ${o.count}문장` : "기록에 없음"}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {chips.length === 0 && !adding && <p className="hint ptags-empty">기록을 저장하면 태그가 붙어요. 직접 넣어도 돼요.</p>}
      <div className="ptags-list">
        {(showAll ? chips : chips.slice(0, TAG_LIMIT)).map((t) => {
          const label = labelOf(t.code);
          const own = mine.has(t.code) || local.added.some((a) => a.code === t.code);
          const direct = evidenceless(t.code);
          return (
            <span
              key={t.code}
              className={"tag-chip pt-chip " + (tagInfo[t.code]?.group ?? "topic") + (own ? " mine" : "") + (leaving === t.code ? " leaving" : "")}
              title={own ? (direct ? "내가 정한 태그 · 기록에서는 안 나와요" : "내가 넣은 태그") : `기록 ${t.count}문장에서 찾았어요`}
            >
              {label}
              <small className="pt-n">{direct ? "직접" : t.count || ""}</small>
              <button type="button" className="pt-x" aria-label={`${label} 태그 빼기`} onClick={() => remove(t.code)}>
                <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2.5 2.5l5 5M7.5 2.5l-5 5" /></svg>
              </button>
            </span>
          );
        })}
        {chips.length > TAG_LIMIT && (
          <button type="button" className="pt-more" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
            {showAll ? "접기" : `+${chips.length - TAG_LIMIT} 더 보기`}
          </button>
        )}
      </div>

      {removed.length > 0 && (
        <div className="pt-removed">
          <button type="button" className="pt-removed-head" aria-expanded={showRemoved} onClick={() => setShowRemoved((v) => !v)}>
            <Icon name={showRemoved ? "chevD" : "chevR"} />뺀 태그 {removed.length}
          </button>
          {showRemoved && (
            <div className="ptags-list">
              {removed.map((e) => (
                <button key={e.code} type="button" className="tag-chip pt-ghost" onClick={() => restore(e.code)} title="다시 넣기">
                  {labelOf(e.code)}
                  <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 5.5A3.2 3.2 0 1 1 3.6 8M3 2.5v3h3" /></svg>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </Fold>
  );
}
