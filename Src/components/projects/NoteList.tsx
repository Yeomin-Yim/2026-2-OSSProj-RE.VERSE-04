"use client";

import { useEffect, useRef, useState } from "react";
import { deleteRecord, setResult } from "@/app/(app)/projects/actions";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useAction } from "@/components/ui/Toast";
import { MoveNoteModal } from "./MoveNoteModal";
import { NoteModal } from "./NoteModal";
import { acceptDragEverywhere, dragGhost, dragState, DRAGGING_CLASS, MOVE_FAILED, NOTE_MIME, type DraggedNote } from "./dragNote";
import { kindIcon, kindLabel, ymd } from "./format";
import type { ProjectRow, RecordView, TagInfo } from "./types";

interface Props {
  records: RecordView[];
  empty: string;
  userName: string;
  /** 예전 호출과 맞추려고 남겨 둔 값. 자료 화면에서는 태그를 보여 주지 않는다 (D007) */
  tagInfo?: TagInfo;
  /** 옮길 수 있는 내 프로젝트 목록. 없으면 '옮기기' 메뉴를 숨긴다 */
  projects?: ProjectRow[];
  /** 처음부터 열어 둘 자료 (검색 결과 → ?record=, D034) */
  openId?: string;
}

/** 자료 목록: 제목 · 유형 · 날짜 (본문은 자료를 눌러 연 창에서, D035). 한 줄마다 ⋮ 메뉴(내용 보기 · 결과물 표시 · 다른 프로젝트로 옮기기 · 삭제)가 있다. */
export function NoteList({ records, empty, userName, projects, openId }: Props) {
  const { pending, run } = useAction();
  const [menu, setMenu] = useState<{ id: string; top: number; left: number } | null>(null);
  const stopAccept = useRef<(() => void) | null>(null);
  useEffect(() => () => stopAccept.current?.(), []);
  const [viewId, setViewId] = useState<string | null>(openId ?? null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [moveId, setMoveId] = useState<string | null>(null);
  /** 끌어서 다른 프로젝트에 놓은 자료: 서버 응답을 기다리지 않고 바로 숨긴다 (D066) */
  const [gone, setGone] = useState<Set<string>>(new Set());

  // 옮기기가 실패하면 숨긴 줄을 되살린다
  useEffect(() => {
    const onFail = (e: Event) => setGone((g) => { const n = new Set(g); n.delete((e as CustomEvent<string>).detail); return n; });
    window.addEventListener(MOVE_FAILED, onFail);
    return () => window.removeEventListener(MOVE_FAILED, onFail);
  }, []);

  // 메뉴 바깥을 누르거나 Esc 를 누르면 닫는다
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  if (!records.length) return <div className="empty-note">{empty}</div>;

  const byId = (id: string | null) => records.find((r) => r.id === id);
  const menuRecord = byId(menu?.id ?? null);
  const viewing = byId(viewId);
  const deleting = byId(deleteId);
  const moving = byId(moveId);
  const canMove = !!projects && projects.length > 1;

  function openMenu(e: React.MouseEvent<HTMLButtonElement>, id: string) {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - 200, rect.right - 180));
    setMenu(menu?.id === id ? null : { id, top: rect.bottom + 4, left });
  }

  return (
    <div style={{ marginTop: 12 }}>
      {records.filter((r) => !gone.has(r.id)).map((r) => {
        return (
        <div
          className={"note" + (canMove ? " draggable" : "")}
          key={r.id}
          draggable={canMove}
          title={canMove ? "끌어서 왼쪽 프로젝트에 놓으면 옮겨져요" : undefined}
          onDragStart={(e) => {
            const note: DraggedNote = { id: r.id, title: r.title, projectId: r.project_id };
            e.dataTransfer.setData(NOTE_MIME, JSON.stringify(note));
            e.dataTransfer.effectAllowed = "move";
            // 커서 옆 카드 · 어디서든 '옮기기' 커서 (금지 표시가 '안 된다'로 오해되지 않게, D095)
            const ghost = dragGhost(r.title);
            e.dataTransfer.setDragImage(ghost, 16, 18);
            setTimeout(() => ghost.remove(), 0);
            dragState.dropped = false;
            stopAccept.current?.();
            stopAccept.current = acceptDragEverywhere();
            document.body.classList.add(DRAGGING_CLASS);
            setMenu(null);
          }}
          onDragEnd={(e) => {
            document.body.classList.remove(DRAGGING_CLASS);
            stopAccept.current?.(); stopAccept.current = null;
            if (dragState.dropped) setGone((g) => new Set(g).add(r.id));
            dragState.dropped = false;
          }}
        >
          <div className="ico"><Icon name={kindIcon(r.kind)} /></div>
          <button type="button" className="nm note-open" onClick={() => setViewId(r.id)} aria-label={`${r.title} 내용 보기`}>
            <b>
              {r.title}
              {r.is_result && <span className="tag-result">결과물</span>}
            </b>
            <small>{ymd(r.recorded_at)} · {userName}{r.has_file ? " · 원본 파일" : ""}</small>
          </button>
          <span className="type">{kindLabel(r.kind)}</span>
          <button className="icon-btn" aria-label={`${r.title} 메뉴`} aria-haspopup="menu" aria-expanded={menu?.id === r.id} onClick={(e) => openMenu(e, r.id)}>
            <Icon name="more" />
          </button>
        </div>
        );
      })}

      {menu && menuRecord && (
        <div className="menu" role="menu" style={{ position: "fixed", zIndex: 120, top: menu.top, left: menu.left, right: "auto" }}>
          <button role="menuitem" onClick={() => setViewId(menuRecord.id)}><Icon name="eye" />내용 보기</button>
          <button role="menuitem" disabled={pending} onClick={() => run(() => setResult(menuRecord.id, !menuRecord.is_result))}>
            <Icon name="star" />{menuRecord.is_result ? "결과물 표시 해제" : "결과물로 표시"}
          </button>
          {canMove && (
            <button role="menuitem" onClick={() => setMoveId(menuRecord.id)}><Icon name="move" />다른 프로젝트로 옮기기</button>
          )}
          <button role="menuitem" className="danger" onClick={() => setDeleteId(menuRecord.id)}><Icon name="trash" />삭제</button>
        </div>
      )}

      {viewing && (
        <NoteModal
          record={viewing}
          onClose={() => setViewId(null)}
          onMove={canMove ? () => setMoveId(viewing.id) : undefined}
        />
      )}

      {moving && projects && (
        <MoveNoteModal record={moving} projects={projects} onClose={() => setMoveId(null)} onMoved={() => setViewId(null)} />
      )}

      {deleting && (
        <Modal onClose={() => setDeleteId(null)}>
          <p style={{ margin: "4px 0 18px", lineHeight: 1.6 }}>&quot;{deleting.title}&quot; 자료를 삭제할까요?</p>
          <div className="modal-actions">
            <button className="btn" onClick={() => setDeleteId(null)}>취소</button>
            <button
              className="btn danger"
              disabled={pending}
              onClick={() => run(() => deleteRecord(deleting.id), () => setDeleteId(null))}
            >
              삭제
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
