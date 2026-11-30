// 자료 끌어서 다른 프로젝트로 옮기기 (D066). 자료 목록(NoteList)과 프로젝트 목록(ProjectsView)이 함께 쓰는 약속.

/** 끄는 자료를 담는 데이터 종류. 다른 끌기(파일·글자)와 섞이지 않게 따로 둔다 */
export const NOTE_MIME = "application/x-recode-note";
/** 끄는 동안 body 에 붙는 class: 놓을 수 있는 프로젝트를 표시한다 */
export const DRAGGING_CLASS = "note-dragging";
/** 옮기기에 실패했을 때 숨긴 자료 줄을 되살리라는 신호 (detail: 자료 id) */
export const MOVE_FAILED = "recode:note-move-failed";

export interface DraggedNote {
  id: string;
  title: string;
  /** 지금 속한 프로젝트: 같은 프로젝트에는 놓을 수 없다 */
  projectId: string;
}

/**
 * 끄는 동안 화면 어디서든 '금지' 커서 대신 옮기기 커서가 보이게 페이지 전체가 끌기를 받는다 (D095).
 * 그래서 dragend 의 dropEffect 로는 '프로젝트에 놓였는지'를 알 수 없다 → 프로젝트에 놓였을 때만 이 값을 켠다.
 */
export const dragState = { dropped: false };

/** 끄는 동안 커서 옆에 따라다니는 작은 카드 ("○○ 옮기는 중") */
export function dragGhost(title: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "drag-ghost";
  const b = document.createElement("b");
  b.textContent = title.length > 22 ? title.slice(0, 21) + "…" : title;
  const s = document.createElement("span");
  s.textContent = "왼쪽 프로젝트에 놓으면 옮겨져요";
  el.append(b, s);
  document.body.appendChild(el);
  return el;
}

/** 끄는 동안만 페이지 전체가 끌기를 받아 커서를 '옮기기'로 둔다. 프로젝트가 아닌 곳에 놓으면 아무 일도 없다 */
export function acceptDragEverywhere(): () => void {
  const over = (e: DragEvent) => {
    if (!e.dataTransfer?.types.includes(NOTE_MIME)) return;
    e.preventDefault();
    if (!(e.target as Element | null)?.closest?.(".drop-ok")) e.dataTransfer.dropEffect = "move";
  };
  const drop = (e: DragEvent) => { if (e.dataTransfer?.types.includes(NOTE_MIME)) e.preventDefault(); };
  document.addEventListener("dragover", over);
  document.addEventListener("drop", drop);
  return () => { document.removeEventListener("dragover", over); document.removeEventListener("drop", drop); };
}
