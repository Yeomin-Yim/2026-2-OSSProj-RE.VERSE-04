"use client";

// 포트폴리오 편집 중에 사진 올리기 (D138)
//   프로젝트 관리의 파일 올리기(FileUploadPanel)와 같은 순서·같은 서버 함수:
//   ① prepareFile → ② Storage 로 TUS 전송 → ③ addFile (사진 1장 = 그 프로젝트의 기록 1개)
//   그래서 올린 사진은 프로젝트 기록에도 남는다 (원본은 프로젝트, 포트폴리오는 고르고 배치만). 서버는 바꾸지 않았다.

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { addFile, prepareFile } from "@/app/(app)/projects/actions";
import { Icon } from "@/components/ui/Icon";
import { MAX_UPLOAD_BYTES, prepareUpload } from "@/lib/client/uploads/prepareUpload";
import { uploadResumable } from "@/lib/client/uploads/resumableUpload";

const PHOTO = /\.(jpe?g|png|webp)$/i;

export function PhotoUpload({ projectId, projectTitle, onUploaded, label = "사진 올리기" }: {
  projectId: string;
  projectTitle?: string;
  /** 올리기가 끝난 사진 기록 id 들 (화면이 문서에 넣는다) */
  onUploaded: (recordIds: string[]) => void;
  label?: string;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function upload(files: FileList | null) {
    if (!files?.length || busy) return;
    setError("");
    const ok: string[] = [];
    const list = Array.from(files);
    for (const [i, file] of list.entries()) {
      if (!PHOTO.test(file.name)) { setError(`${file.name}: JPG · PNG · WEBP 사진만 올릴 수 있어요`); continue; }
      if (file.size > MAX_UPLOAD_BYTES || file.size < 100) { setError(`${file.name}: 올릴 수 없는 크기예요`); continue; }
      setBusy(`${i + 1}/${list.length} 올리는 중`);
      try {
        const prepared = await prepareUpload(file);
        const target = await prepareFile(file.name);
        if (!target.ok) { setError(target.message); continue; }
        await uploadResumable(prepared.file, target, (p) => setBusy(`${i + 1}/${list.length} 올리는 중 ${Math.round(p)}%`));
        setBusy(`${i + 1}/${list.length} 저장하는 중`);
        const r = await addFile({ recordId: target.recordId, project_id: projectId, title: file.name.replace(/\.[^.]+$/, ""), fileName: file.name });
        if (r.ok) ok.push(target.recordId); else setError(r.message);
      } catch {
        setError("연결이 끊겼어요. 다시 시도해 주세요.");
      }
    }
    setBusy(null);
    if (input.current) input.current.value = "";
    if (ok.length) { onUploaded(ok); router.refresh(); }
  }

  return (
    <div className="evx-up">
      <input ref={input} type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => void upload(e.target.files)} />
      <button type="button" className="btn sm" disabled={!!busy} onClick={() => input.current?.click()}>
        {busy ? <><span className="spinner" />{busy}</> : <><Icon name="upload" />{label}</>}
      </button>
      <small>{projectTitle ? `'${projectTitle}' 기록에도 사진으로 남아요.` : "프로젝트 기록에도 사진으로 남아요."}</small>
      {error && <small className="err" role="alert">{error}</small>}
    </div>
  );
}
