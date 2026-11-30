"use client";

import { useState } from "react";
import { addNote } from "@/app/(app)/projects/actions";
import { Modal } from "@/components/ui/Modal";
import { Segmented } from "@/components/ui/Segmented";
import { useAction, useToast } from "@/components/ui/Toast";
import { FileUploadPanel } from "./FileUploadPanel";
import { autoTitle } from "@/lib/core/projects/autoTitle";

export type AddKind = "file" | "link" | "memo";

/** 자료 추가: 파일(PDF·DOCX·사진) · 노트 · 링크 (D095: 메모 → 노트, 노트는 제목을 직접 붙일 수 있다) */
export function AddNoteModal({ projectId, initialKind = "link", onClose }: { projectId: string; initialKind?: AddKind; onClose: () => void }) {
  const toast = useToast();
  const { pending, run } = useAction();
  const [kind, setKind] = useState<AddKind>(initialKind);
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [uploading, setUploading] = useState(false);

  // 파일을 올리는 동안에는 닫히지 않게 한다 (Esc · 바깥 누르기 포함)
  const close = () => {
    if (uploading) return toast("파일을 올리는 중이에요. 끝날 때까지 기다려 주세요");
    onClose();
  };

  function save() {
    if (kind === "file") return;
    if (kind === "link" && !url.trim()) return toast("링크 주소를 입력해 주세요");
    if (kind === "memo" && !text.trim()) return toast("노트 내용을 입력해 주세요");
    // 링크는 사이트 이름으로 자동(D050 · D070). 노트는 제목을 적으면 그대로, 비우면 첫 줄로 (D095)
    const name = (kind === "memo" && title.trim()) || autoTitle(kind, { url, text });
    run(
      () => addNote({ project_id: projectId, kind, title: name, url: kind === "link" ? url.trim() : "", text: text.trim() }),
      onClose,
    );
  }

  return (
    <Modal title={kind === "file" ? "파일 올리기" : kind === "memo" ? "노트 추가" : "링크 추가"} onClose={close}>
      <div className="field">
        {/* 공용 Segmented: 손으로 만든 .seg 는 칸 수(--n)가 없어 세로로 쌓였다 (D043 감사) */}
        {uploading ? <div className="hint">파일을 올리는 중에는 종류를 바꿀 수 없어요.</div> : (
          <Segmented label="자료 종류" value={kind} onChange={setKind} options={[{ value: "file", label: "파일" }, { value: "memo", label: "노트" }, { value: "link", label: "링크" }]} />
        )}
      </div>

      {kind === "file" ? (
        <FileUploadPanel projectId={projectId} onClose={close} onBusyChange={setUploading} />
      ) : (
        <>
          {/* 꼭 필요한 칸(주소·메모 내용)만. 이름은 자동 (D050 · D070) */}
          {kind === "link" && (
            <div className="field">
              <label htmlFor="add-note-url">링크 주소</label>
              <input id="add-note-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" autoFocus inputMode="url" />
              {/* 링크가 무엇을 위한 칸인지 (D071) */}
              <p className="hint" style={{ margin: "6px 0 0" }}>캔바·패들렛·구글 문서·유튜브·노션·피그마·배포한 사이트처럼 파일로 못 올리는 결과물이나 자료를 남겨요. 공개된 페이지면 제목을 알아서 가져와요.</p>
            </div>
          )}
          {kind === "memo" && (
            <div className="field">
              <label htmlFor="add-note-title">제목 <span className="hint" style={{ fontWeight: 400 }}>(선택)</span></label>
              <input id="add-note-title" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder="비워 두면 첫 줄로 정해져요" autoFocus />
            </div>
          )}
          <div className="field">
            <label htmlFor="add-note-text">{kind === "link" ? "설명 (선택)" : "내용"}</label>
            <textarea id="add-note-text" value={text} onChange={(e) => setText(e.target.value)}  placeholder={kind === "link" ? "비워 두면 페이지 소개 글을 가져와요. 내가 한 일을 한두 줄 적으면 분석에 더 잘 쓰여요." : "한 일, 느낀 점, 회의 내용… 생각나는 대로 적어도 돼요. 분석에 함께 써요."} />
          </div>
          <div className="modal-actions">
            <button className="btn" onClick={onClose}>취소</button>
            <button className="btn primary" disabled={pending} onClick={save}>{pending ? "저장 중…" : "추가"}</button>
          </div>
        </>
      )}
    </Modal>
  );
}
