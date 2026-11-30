"use client";

import { useState } from "react";
import { addNote } from "@/app/(app)/projects/actions";
import { Modal } from "@/components/ui/Modal";
import { Segmented } from "@/components/ui/Segmented";
import { useAction, useToast } from "@/components/ui/Toast";
import { FileUploadPanel } from "./FileUploadPanel";
import { autoTitle } from "@/lib/core/projects/autoTitle";

export type AddKind = "file" | "link" | "memo";

/** 자료 추가: 파일(PDF·DOCX·사진) · 링크 · 메모 */
export function AddNoteModal({ projectId, initialKind = "link", onClose }: { projectId: string; initialKind?: AddKind; onClose: () => void }) {
  const toast = useToast();
  const { pending, run } = useAction();
  const [kind, setKind] = useState<AddKind>(initialKind);
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [uploading, setUploading] = useState(false);

  // 파일을 올리는 동안에는 닫히지 않게 한다 (Esc · 바깥 누르기 포함)
  const close = () => {
    if (uploading) return toast("파일을 올리는 중이에요. 끝날 때까지 기다려 주세요");
    onClose();
  };

  function save() {
    if (kind === "file") return;
    if (kind === "link" && !url.trim()) return toast("링크 주소를 입력해 주세요");
    if (kind === "memo" && !text.trim()) return toast("메모 내용을 입력해 주세요");
    // 이름은 묻지 않는다: 메모 첫 줄 · 링크 사이트 이름으로 자동 (D050 · D070)
    const name = autoTitle(kind, { url, text });
    run(
      () => addNote({ project_id: projectId, kind, title: name, url: kind === "link" ? url.trim() : "", text: text.trim() }),
      onClose,
    );
  }

  return (
    <Modal title="자료 추가" onClose={close}>
      <div className="field">
        {/* 공용 Segmented: 손으로 만든 .seg 는 칸 수(--n)가 없어 세로로 쌓였다 (D043 감사) */}
        {uploading ? <div className="hint">파일을 올리는 중에는 종류를 바꿀 수 없어요.</div> : (
          <Segmented label="자료 종류" value={kind} onChange={setKind} options={[{ value: "file", label: "파일" }, { value: "link", label: "링크" }, { value: "memo", label: "메모" }]} />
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
          <div className="field">
            <label htmlFor="add-note-text">{kind === "link" ? "설명 (선택)" : "메모 내용"}</label>
            <textarea id="add-note-text" value={text} onChange={(e) => setText(e.target.value)} autoFocus={kind === "memo"} placeholder={kind === "link" ? "비워 두면 페이지 소개 글을 가져와요. 내가 한 일을 한두 줄 적으면 분석에 더 잘 쓰여요." : "생각나는 대로 적어도 돼요. 분석에 함께 써요."} />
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
