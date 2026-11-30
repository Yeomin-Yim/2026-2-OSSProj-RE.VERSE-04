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
