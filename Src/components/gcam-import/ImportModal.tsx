"use client";

// 거캠 회고록 가져오기 (D038·D039·D103). 학생이 하는 일은 PDF 고르기.
//   ① startImport → PDF 를 Storage 에 TUS로 직접 전송
//   ② runImportInBackground: 읽기 → 묶기 → 자동 저장까지 서버가 응답 뒤에 한다. 창을 닫아도 된다.
//      열어 두면 pollImport 로 진행률만 본다. 진행 칩(ImportChip)도 같은 방식으로 앱 어디서나.
//   ③ 결과 한 장: 프로젝트별 노트 수 · 애매한 노트만 2개씩 "어디 거예요?" · 되돌리기
// 검토 화면(DraftEditor)은 없다 — 학생에게 AI 묶음을 교정하는 일을 시키지 않는다 (D039). 고칠 것은 저장 뒤 프로젝트 관리에서.
// 예전에 읽어 두고 저장하지 않은 가져오기(auto 표시 없음)는 '저장 / 버리기'만 묻는다.
// 진행률은 서버가 저장한 pages_done / page_count 만 보여 준다 (화면에서 숫자를 지어내지 않는다).

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  acceptImportAsks, answerImportAsk, discardImport, getActiveImports, importNoteText, importProjectNotes, setImportHints, markImportSeen, pollImport, retryImport, runImportInBackground, saveReadyImport, startImport, undoImport,
} from "@/app/(app)/projects/importActions";
import type { ImportBrief } from "@/lib/server/gcam-import/import";
import type { ImportResult } from "@/lib/server/gcam-import/draft";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { announceImport } from "./ImportChip";
import { MAX_UPLOAD_BYTES, prepareUpload } from "@/lib/client/uploads/prepareUpload";
import { importStage, type ImportStage } from "@/lib/core/index.ts";
import { uploadResumable } from "@/lib/client/uploads/resumableUpload";

const MAX_BYTES = MAX_UPLOAD_BYTES;
const MAX_PAGES = 120; // import.ts MAX_PAGES
const POLL_MS = 3000;
/** 확인할 노트는 한 번에 2개까지 (설계 원칙) */
const ASK_AT_ONCE = 2;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const UPLOAD_FAILED = "PDF를 끝까지 올리지 못했어요. 인터넷 연결을 확인한 뒤 같은 파일을 다시 골라 주세요. 지금까지 쓴 기록은 그대로예요.";

type Phase =
  | { k: "pick" }
  | { k: "batch" }
  | { k: "uploading"; fileName: string }
  | { k: "reading" }
  | { k: "legacy"; brief: ImportBrief }
  | { k: "result"; brief: ImportBrief; result: ImportResult }
  | { k: "undone" }
  | { k: "error"; message: string; canRetry: boolean };

/** stage: 단계 n/4 와 막대 (D137). 숫자는 서버가 저장한 쪽수·전송률만 */
type BatchItem = { key: string; name: string; id?: string; status: "ready" | "uploading" | "reading" | "saved" | "error"; progress: number; seen?: boolean; message?: string; stage?: ImportStage };

interface Props {
  myProjects: { id: string; title: string }[];
  onClose: () => void;
}

export function ImportModal({ myProjects, onClose }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>({ k: "pick" });
  const [id, setId] = useState<string | null>(null);
  const [brief, setBrief] = useState<ImportBrief | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadNote, setUploadNote] = useState("");
  const [batch, setBatch] = useState<BatchItem[]>([]);
  const batchRef = useRef<BatchItem[]>([]);
  const batchWatching = useRef(false);
  const initialized = useRef(false);
  const [batchUploading, setBatchUploading] = useState(false);
  const alive = useRef(true);
  const watching = useRef<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const changeBatch = useCallback((update: (list: BatchItem[]) => BatchItem[]) => {
    const next = update(batchRef.current);
    batchRef.current = next;
    setBatch(next);
    // 브라우저에는 목록을 저장하지 않는다 (D137): 다시 열면 서버의 '아직 안 본 회고록' 목록으로 그린다
  }, []);
  const patchBatch = useCallback((key: string, change: Partial<BatchItem>) => {
    changeBatch((list) => list.map((item) => item.key === key ? { ...item, ...change } : item));
  }, [changeBatch]);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  /** 서버 상태에 맞는 화면으로 */
  const show = useCallback((b: ImportBrief) => {
    setBrief(b);
    // 읽다가 실패해 멈춤 (D133): 기다리게 두지 않고 안내와 버튼을 보여 준다
    if (b.status === "reading" && b.failure) { setPhase({ k: "error", message: b.failure.message, canRetry: !b.failure.missing }); return; }
    if (b.status === "saved" && b.result) {
      if (b.result.undone) { setPhase({ k: "pick" }); return; }
      setPhase({ k: "result", brief: b, result: b.result });
      router.refresh(); // 새 프로젝트·노트를 목록에
      return;
    }
    if (b.status === "ready" && !b.auto) { setPhase({ k: "legacy", brief: b }); return; }
    setPhase({ k: "reading" });
  }, [router]);

  /** ② 서버가 백그라운드로 읽고 저장하는 동안 진행률만 본다. 멈춰 있으면 pollImport 가 다시 돌린다 (D038) */
  const watch = useCallback(async (importId: string) => {
    if (watching.current === importId) return;
    watching.current = importId;
    try {
      while (alive.current && watching.current === importId) {
        const r = await pollImport(importId);
        if (!alive.current || watching.current !== importId) return;
        if (!r.ok) { setPhase({ k: "error", message: r.message, canRetry: true }); return; }
        announceImport(r.import);
        show(r.import);
        if (r.import.status === "saved" || (r.import.status === "ready" && !r.import.auto) || r.import.failure) return;
        await sleep(POLL_MS);
      }
    } catch {
      if (alive.current) setPhase({ k: "error", message: "서버와 연결이 끊겼어요. 읽기는 서버에서 계속돼요. 다시 시도하면 진행 상황을 다시 불러와요.", canRetry: true });
    } finally {
      if (watching.current === importId) watching.current = null;
    }
  }, [show]);

  const watchBatch = useCallback(async () => {
    if (batchWatching.current) return;
    batchWatching.current = true;
    try {
      while (alive.current) {
        const pending = batchRef.current.filter((x) => x.id && x.status === "reading");
        if (!pending.length) return;
        for (const item of pending) {
          const r = await pollImport(item.id!);
          if (!alive.current) return;
          if (!r.ok) { patchBatch(item.key, { status: "error", message: r.message }); continue; }
          if (r.import.status === "reading" && r.import.failure) { patchBatch(item.key, { name: r.import.file_name, status: "error", message: r.import.failure.message }); continue; }
          patchBatch(item.key, { name: r.import.file_name, status: r.import.status === "saved" ? "saved" : "reading", seen: !!r.import.result?.seen, stage: importStage(r.import), message: undefined });
          if (r.import.status === "saved") router.refresh();
        }
        await sleep(POLL_MS);
      }
    } finally { batchWatching.current = false; }
  }, [patchBatch, router]);

  // 아직 끝나지 않았거나 결과를 안 본 가져오기가 있으면 바로 그 화면으로
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    // 아직 결과를 안 본 회고록이 여럿이면 목록으로, 하나면 그 화면으로 (D137). 서버 상태 그대로라 끝난 건 바로 '결과 보기'
    getActiveImports()
      .then((r) => {
        if (!alive.current || !r.ok || !r.imports.length) return;
        if (r.imports.length > 1) {
          changeBatch(() => r.imports.map((b) => ({
            key: b.id, id: b.id, name: b.file_name, progress: 100, seen: !!b.result?.seen, stage: importStage(b),
            ...(b.failure ? { status: "error" as const, message: b.failure.message } : { status: b.status === "saved" ? "saved" as const : "reading" as const }),
          })));
          setPhase({ k: "batch" });
          void watchBatch();
          return;
        }
        const one = r.imports[0];
        setId(one.id);
        show(one);
        if (one.status === "reading" || one.status === "saving" || (one.status === "ready" && one.auto)) void watch(one.id);
      })
      .catch(() => { /* 못 불러와도 새로 올리면 된다 */ });
  }, [show, watch, watchBatch, changeBatch]);

  async function beginMany(files: File[]) {
    const list = files.map((file, index) => ({ key: `${Date.now()}-${index}`, name: file.name, status: "ready" as const, progress: 0 }));
    changeBatch(() => list);
    setPhase({ k: "batch" });
    setBatchUploading(true);
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const key = list[i].key;
        if (!/\.pdf$/i.test(file.name) || file.size === 0 || file.size > MAX_BYTES) {
          patchBatch(key, { status: "error", message: file.size > MAX_BYTES ? "50MB보다 커요. 파일 하나당 50MB까지 올릴 수 있어요" : "PDF 파일만 올릴 수 있어요" });
          continue;
        }
        patchBatch(key, { status: "uploading", message: "파일을 준비하고 있어요" });
        let createdId: string | null = null;
        try {
          const prepared = await prepareUpload(file);
          const started = await startImport(file.name);
          if (!started.ok) throw new Error(started.message);
          createdId = started.id;
          patchBatch(key, { id: started.id, message: prepared.note });
          try {
            await uploadResumable(prepared.file, { ...started, mime: "application/pdf" }, (progress) => patchBatch(key, { progress, stage: importStage({ status: "reading", page_count: null, pages_done: 0 }, progress) }));
          } catch {
            throw new Error(UPLOAD_FAILED);
          }
          createdId = null; // 다 올라갔다: 이제부터는 서버가 맡는다
          const run = await runImportInBackground(started.id);
          if (!run.ok) throw new Error(run.message);
          patchBatch(key, { status: "reading", progress: 100, message: undefined, stage: importStage(run.import) });
          announceImport(run.import);
        } catch (error) {
          // 올리다 끊겼으면 빈 가져오기가 '읽는 중'으로 남지 않게 바로 지운다 (D133)
          if (createdId) void discardImport(createdId).catch(() => undefined);
          patchBatch(key, { id: undefined, status: "error", message: error instanceof Error ? error.message : UPLOAD_FAILED });
        }
      }
    } finally {
      setBatchUploading(false);
      void watchBatch();
    }
  }

  function pickFiles(files: File[]) {
    if (files.length === 1) void begin(files[0]);
    else if (files.length > 1) void beginMany(files);
  }

  // ① 파일 고르기 → 올리기 → 서버에 맡기기
  async function begin(file: File) {
    setFileError(null);
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") return setFileError("PDF 파일만 가져올 수 있어요.");
    if (file.size === 0) return setFileError("빈 파일이에요.");
    if (file.size > MAX_BYTES) return setFileError(`파일 하나당 50MB까지 올릴 수 있어요. (이 파일은 ${(file.size / 1024 / 1024).toFixed(1)}MB)`);

    setPhase({ k: "uploading", fileName: file.name });
    let createdId: string | null = null;
    try {
      setUploadProgress(0);
      setUploadNote("파일을 준비하고 있어요");
      const prepared = await prepareUpload(file);
      setUploadNote(prepared.note);
      const s = await startImport(file.name);
      if (!alive.current) return;
      if (!s.ok) return setPhase({ k: "error", message: s.message, canRetry: false });
      createdId = s.id;
      await uploadResumable(prepared.file, { ...s, mime: "application/pdf" }, setUploadProgress);
      createdId = null;
      if (!alive.current) return;
      setId(s.id);
      // 바로 알 수 있는 실패(쪽 수 한도 등)만 기다리고, 읽기·묶기·저장은 서버가 알아서 한다
      const run = await runImportInBackground(s.id);
      if (!alive.current) return;
      if (!run.ok) return setPhase({ k: "error", message: run.message, canRetry: false });
      announceImport(run.import);
      show(run.import);
      void watch(s.id);
    } catch {
      if (createdId) void discardImport(createdId).catch(() => undefined); // 빈 가져오기를 남기지 않는다 (D133)
      if (alive.current) setPhase({ k: "error", message: UPLOAD_FAILED, canRetry: false });
    }
  }

  // 가져오기 중단 (D099): 서버의 가져오기를 지우면 일꾼은 다음 단계에서 멈춘다(지운 가져오기는 이어서 읽지 않음)
  const [stopAsk, setStopAsk] = useState(false);
  function stop() {
    if (!id) return;
    void act(() => discardImport(id), () => {
      announceImport(null);
      setStopAsk(false);
      restart();
      toast("가져오기를 멈췄어요");
    });
  }

  /** 실패로 멈춘 것이면 서버에 다시 맡기고, 연결만 끊겼던 것이면 진행 상황을 다시 불러온다 */
  function retry(importId: string) {
    if (!brief?.failure) { void watch(importId); return; }
    void act(() => retryImport(importId), (r) => {
      setPhase({ k: "reading" });
      if ("import" in r) { announceImport(r.import); setBrief(r.import); }
      void watch(importId);
    });
  }

  function restart() {
    watching.current = null;
    setId(null);
    setBrief(null);
    setPhase({ k: "pick" });
  }

  /** 결과를 봤다: 칩을 내리고 닫는다 */
  async function finish() {
    if (phase.k === "result" && id) {
      const marked = await markImportSeen(id);
      if (!marked.ok) { toast(marked.message); return; }
      if (batchRef.current.length) {
        const item = batchRef.current.find((x) => x.id === id);
        if (item) patchBatch(item.key, { seen: true });
      }
      announceImport(null); // 칩이 서버에 다시 묻는다: 다 본 회고록은 빠진다
    }
    if (batchRef.current.length) {
      // 모두 끝났고 모두 확인했으면 목록으로 돌아가지 않고 닫는다 (D137). 다음에 열면 새로 고르기부터
      const list = batchRef.current;
      const allSeen = list.every((x) => x.status === "error" || (x.status === "saved" && x.seen));
      if (allSeen && !list.some((x) => x.status === "error")) {
        toast(`회고록 ${list.length}개를 모두 정리했어요`);
        changeBatch(() => []);
        onClose();
        return;
      }
      setPhase({ k: "batch" });
      return;
    }
    onClose();
  }

  async function act<T extends { ok: boolean; message?: string }>(work: () => Promise<T>, then: (r: T) => void) {
    if (busy) return;
    setBusy(true);
    try {
      const r = await work();
      if (!alive.current) return;
      if (!r.ok) { toast(r.message || "처리하지 못했어요"); return; }
      then(r);
    } catch {
      toast("서버와 연결이 끊겼어요. 다시 시도해 주세요.");
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  /** 실패한 항목은 화면에서만 숨기지 않고 서버의 가져오기 기록·원본 PDF도 버린다. */
  function removeFailed(item: BatchItem) {
    if (busy || batchUploading || item.status !== "error") return;
    const removeRow = () => {
      changeBatch((list) => list.filter((x) => x.key !== item.key));
      if (!batchRef.current.length) setPhase({ k: "pick" });
    };
    if (!item.id) return removeRow();
    void act(() => discardImport(item.id!), () => { removeRow(); announceImport(null); });
  }

  /** 다른 파일을 고를 때도 실패 기록을 서버에 남겨 다음에 다시 나타나게 하지 않는다. */
  async function clearFailedAndPick() {
    if (busy || batchUploading) return;
    setBusy(true);
    try {
      for (const item of batchRef.current.filter((x) => x.status === "error")) {
        if (item.id) {
          const r = await discardImport(item.id);
          if (!r.ok) { toast(r.message || "실패한 항목을 지우지 못했어요."); return; }
          announceImport(null);
        }
        changeBatch((list) => list.filter((x) => x.key !== item.key));
      }
      changeBatch(() => []);
      setPhase({ k: "pick" });
    } catch {
      toast("서버와 연결이 끊겨 항목을 지우지 못했어요. 다시 시도해 주세요.");
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  const close = () => {
    if (batchUploading) return toast("선택한 PDF를 올리는 중이에요. 잠시만 기다려 주세요");
    if (phase.k === "uploading") return toast("PDF를 올리는 중이에요. 잠시만 기다려 주세요");
    if (phase.k === "reading" || phase.k === "batch") toast("다 정리하면 프로젝트 목록에서 확인할 수 있어요");
    if (phase.k === "result") return void finish();
    onClose();
  };

  return (
    <Modal title="거캠 회고록 가져오기" onClose={close} dismissible={!batchUploading && phase.k !== "result" && phase.k !== "reading" && phase.k !== "uploading"}>
      {(phase.k === "uploading" || phase.k === "reading" || phase.k === "error") && <Steps phase={phase} view={brief} uploaded={!!id} />}

      {/* ───── 파일 고르기 */}
      {phase.k === "pick" && (
        <div className="imp-pick">
          <p className="imp-lead">거꾸로캠퍼스 <b>&apos;거캐머의 하루&apos;</b>에서 내려받은 <b>PDF</b>를 넣어 주세요. 나머지는 RE:Cord가 알아서 정리해요.</p>
          <button type="button" className="imp-drop" onClick={() => fileInput.current?.click()}>
            <Icon name="upload" />
            <b>PDF 파일 고르기 · 여러 개 가능</b>
            <small>또는 여기로 끌어다 놓기 · {MAX_PAGES}쪽 · 파일 하나당 50MB까지</small>
          </button>
          <input
            ref={fileInput}
            type="file"
            multiple
            accept=".pdf,application/pdf"
            hidden
            onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; pickFiles(files); }}
          />
          <DropCatcher onFiles={pickFiles} />
          {fileError && <p className="imp-error" role="alert">{fileError}</p>}
          <p className="imp-fine">올리고 나면 창을 닫아도 돼요. 이미 있는 기록은 지우지 않고, 같은 회고록을 다시 넣어도 노트가 두 번 생기지 않아요.</p>
        </div>
      )}

      {phase.k === "batch" && (
        <div className="imp-pick" role="status">
          <p className="imp-lead">선택한 PDF {batch.length}개를 파일별로 올리고 정리해요. 다 올라간 파일은 창을 닫아도 서버가 끝까지 정리해요.</p>
          <ul className="upl-list">
            {batch.map((item) => <li key={item.key} className="upl-item">
              <div className="body"><b>{item.name}</b>
                <small className="msg">{item.status === "error" ? (item.message || "실패했어요")
                  : item.status === "saved" ? (item.seen ? "정리 완료 · 확인했어요" : "정리 완료 · 결과를 확인해 주세요")
                  : item.status === "ready" ? "차례를 기다리는 중"
                  : item.stage ? `${item.stage.step}/4 ${item.stage.label}${item.stage.detail ? ` · ${item.stage.detail}` : ""}`
                  : item.message || "준비하는 중"}</small>
                {(item.status === "uploading" || item.status === "reading") && <progress value={item.stage?.pct ?? 0} max={100} aria-label={`${item.name} 진행률`} />}
              </div>
              {item.status === "saved" && item.id && <button className="btn sm" onClick={() => { setId(item.id!); void pollImport(item.id!).then((r) => { if (r.ok) show(r.import); }); }}>결과 보기</button>}
              {item.status === "error" && <button type="button" className="btn sm" aria-label={`${item.name} 실패 항목 삭제`} disabled={busy || batchUploading} onClick={() => removeFailed(item)}>삭제</button>}
            </li>)}
          </ul>
          <div className="modal-actions">
            {!batchUploading && batch.every((item) => item.status === "error" || (item.status === "saved" && item.seen)) && <button className="btn" disabled={busy} onClick={() => void clearFailedAndPick()}>{batch.some((item) => item.status === "error") ? "실패 항목 지우고 다른 파일 고르기" : "다른 파일 고르기"}</button>}
            <button className="btn primary" disabled={batchUploading} onClick={onClose}>{batchUploading ? "올리는 중…" : "닫기"}</button>
          </div>
        </div>
      )}

      {/* ───── 서버가 읽는 중 */}
      {phase.k === "uploading" && <div className="imp-wait" role="status"><p>{uploadNote} · {uploadProgress}% 전송</p><progress value={uploadProgress} max={100} aria-label="PDF 전송률" /></div>}
      {phase.k === "reading" && (
        <>
          {id && <HintBox importId={id} />}
          <div className="imp-bg" role="status">
            <p>창을 닫고 다른 걸 해도 끝까지 읽고 정리해 둘게요. 다 되면 화면 오른쪽 아래에서 알려 드려요.</p>
          </div>
          {stopAsk ? (
            <div className="imp-confirm" role="alertdialog" aria-label="가져오기 중단 확인">
              <b>가져오기를 멈출까요?</b>
              <p>지금까지 읽은 내용은 버려져요. 나중에 같은 PDF를 다시 넣으면 처음부터 읽어요.</p>
              <div className="modal-actions">
                <button className="btn" onClick={() => setStopAsk(false)}>계속 읽기</button>
                <button className="btn danger" disabled={busy} onClick={stop}>{busy ? "멈추는 중…" : "중단하기"}</button>
              </div>
            </div>
          ) : (
            <div className="modal-actions">
              {id && <button className="btn left ghost danger-text" onClick={() => setStopAsk(true)}>가져오기 중단</button>}
              <button className="btn primary" onClick={onClose}>닫고 다른 거 하기</button>
            </div>
          )}
        </>
      )}

      {/* ───── 예전에 읽어 두고 저장하지 않은 것 */}
      {phase.k === "legacy" && (
        <>
          <div className="imp-bg">
            <b>읽어 둔 회고록이 있어요</b>
            <p>{phase.brief.file_name} · 아직 저장하지 않았어요. 내 회고록이 맞으면 저장하고, 아니면 버려 주세요.</p>
          </div>
          <div className="modal-actions">
            <button className="btn left" disabled={busy} onClick={() => void act(() => discardImport(phase.brief.id), () => { announceImport(null); restart(); toast("버렸어요"); })}>버리기</button>
            <button className="btn primary" disabled={busy} onClick={() => void act(() => saveReadyImport(phase.brief.id), (r) => { if ("import" in r) { announceImport(r.import); show(r.import); } })}>
              {busy ? <><span className="spinner" aria-hidden="true" />저장하는 중…</> : "저장하기"}
            </button>
          </div>
        </>
      )}

      {/* ───── 결과 한 장 */}
      {phase.k === "result" && id && (
        <ResultView
          importId={id}
          myProjects={myProjects}
          result={phase.result}
          busy={busy}
          onOpen={(pid) => { void finish(); router.push(`/projects/${pid}`); }}
          onAnswer={(rid, pid) => void act(() => answerImportAsk(id, rid, pid), (r) => { if ("import" in r) show(r.import); })}
          onUndo={() => void act(() => undoImport(id), () => { announceImport(null); setPhase({ k: "undone" }); router.refresh(); })}
          onDone={() => void finish()}
          onAccept={async () => {
            const r = await acceptImportAsks(id);
            if (!r.ok) { toast(r.message); return false; }
            return true;
          }}
        />
      )}

      {phase.k === "undone" && (
        <>
          <div className="imp-done" role="status">
            <Icon name="check" />
            <b>되돌렸어요</b>
            <p>이번에 새로 만든 노트와 빈 프로젝트를 지웠어요. 원래 있던 기록은 그대로예요.</p>
          </div>
          <div className="modal-actions">
            <button className="btn" onClick={restart}>다른 파일 넣기</button>
            <button className="btn primary" onClick={onClose}>닫기</button>
          </div>
        </>
      )}

      {phase.k === "error" && (
        <>
          <p className="imp-error" role="alert">{phase.message}</p>
          <div className="modal-actions">
            <button className="btn left" onClick={restart}>다른 파일로</button>
            {id && <button className="btn danger" disabled={busy} onClick={() => void act(() => discardImport(id), () => { announceImport(null); restart(); toast("실패한 가져오기 기록을 삭제했어요"); })}>실패 항목 삭제</button>}
            <button className="btn" onClick={onClose}>닫기</button>
            {phase.canRetry && id && <button className="btn primary" disabled={busy} onClick={() => retry(id)}>다시 시도</button>}
          </div>
        </>
      )}
    </Modal>
  );
}

/**
 * 기다리는 동안 이번 학기 프로젝트 이름을 받는다 (D100). 적을 때마다 서버에 보내
 * 묶기 전이면 AI 가 참고하고, 묶기가 시작된 뒤면 닮은 프로젝트 제목을 이 이름으로 바꾼다. 안 적어도 된다.
 */
function HintBox({ importId }: { importId: string }) {
  const [list, setList] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const send = (next: string[]) => {
    setList(next);
    void setImportHints(importId, next).then((r) => {
      if (!r.ok) return setNote("이름을 전하지 못했어요. 다시 적어 주세요.");
      setNote(r.stage === "renamed" ? (r.renamed ? "이미 정리가 끝나서, 닮은 프로젝트 이름을 바꿔 뒀어요." : "이미 정리가 끝났어요. 닮은 프로젝트가 없어서 그대로 뒀어요.") : "고마워요! 묶을 때 참고할게요.");
    }, () => setNote("이름을 전하지 못했어요. 다시 적어 주세요."));
  };
  const add = () => {
    const t = text.trim();
    if (!t || list.includes(t) || list.length >= 10) return;
    setText("");
    send([...list, t]);
  };
  return (
    <section className="imp-hint">
      <b>기다리는 동안, 이번 학기에 한 프로젝트를 알려 줄래요?</b>
      <p>이름만 적어도 돼요. 더 정확하게 묶는 데 써요. 안 적어도 괜찮아요.</p>
      <div className="imp-hint-row">
        <input
          value={text}
          maxLength={30}
          placeholder="예: 비건 지도 팀 프로젝트, 개주프 e북"
          aria-label="이번 학기 프로젝트 이름"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); add(); } }}
        />
        <button type="button" className="btn sm" disabled={!text.trim()} onClick={add}>추가</button>
      </div>
      {list.length > 0 && (
        <div className="imp-hint-chips">
          {list.map((h) => (
            <span key={h} className="imp-hint-chip">
              {h}
              <button type="button" aria-label={`${h} 빼기`} onClick={() => send(list.filter((x) => x !== h))}>×</button>
            </span>
          ))}
        </div>
      )}
      {note && <small className="imp-hint-note" role="status">{note}</small>}
    </section>
  );
}

/** 확인할 노트: 제목을 누르면 본문이 펼쳐진다 — 읽어 봐야 어디 둘지 고를 수 있다 (D097) */
function AskNote({ recordId, title }: { recordId: string; title: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && text === null && !failed) {
      void importNoteText(recordId).then((r) => (r.ok ? setText(r.text) : setFailed(true)), () => setFailed(true));
    }
  }
  return (
    <>
      <button type="button" className="imp-ask-title" aria-expanded={open} onClick={toggle}>
        <b>{title}</b>
        <span>{open ? "접기" : "내용 보기"}<Icon name={open ? "chevD" : "chevR"} /></span>
      </button>
      {open && (
        <div className="imp-ask-body">
          <span className="imp-ask-body-k">노트 내용</span>
          <div className="imp-ask-body-t">
            {failed ? "내용을 불러오지 못했어요." : text === null ? <span className="imp-ask-loading">불러오는 중…</span> : text || "(내용 없음)"}
          </div>
        </div>
      )}
    </>
  );
}

/** 결과의 프로젝트 한 줄: 누르면 이번에 들어간 노트가 펼쳐지고, 노트를 누르면 내용이 보인다 (D102) */
function ProjectRow({ importId, p, onOpen }: { importId: string; p: ImportResult["projects"][number]; onOpen: () => void }) {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState<{ id: string; title: string; recorded_at: string | null }[] | null>(null);
  const [failed, setFailed] = useState(false);
  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && notes === null && !failed) void importProjectNotes(importId, p.id).then((r) => (r.ok ? setNotes(r.notes) : setFailed(true)), () => setFailed(true));
  }
  return (
    <div className={"imp-proj" + (open ? " open" : "")}>
      <button className="imp-proj-row" aria-expanded={open} onClick={toggle}>
        <i className="sq" />
        <span>{p.title || "(이름 없음)"}{p.isNew && !p.classLike && <em>새 프로젝트</em>}</span>
        <small>노트 {p.notes}</small>
        <Icon name={open ? "chevD" : "chevR"} />
      </button>
      {open && (
        <div className="imp-proj-notes">
          {failed ? <p className="imp-fine">노트를 불러오지 못했어요.</p>
            : notes === null ? <p className="imp-fine">불러오는 중…</p>
            : notes.length ? notes.map((n) => <NoteLine key={n.id} id={n.id} title={n.title} date={n.recorded_at} />)
            : <p className="imp-fine">이번에 새로 들어간 노트는 없어요.</p>}
          <button type="button" className="imp-proj-open" onClick={onOpen}>프로젝트에서 보기<Icon name="chevR" /></button>
        </div>
      )}
    </div>
  );
}

/** 펼친 프로젝트 안의 노트 한 줄: 누르면 내용 */
function NoteLine({ id, title, date }: { id: string; title: string; date: string | null }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string | null>(null);
  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && text === null) void importNoteText(id).then((r) => setText(r.ok ? r.text : "내용을 불러오지 못했어요."), () => setText("내용을 불러오지 못했어요."));
  }
  return (
    <div className="imp-nl">
      <button type="button" className="imp-nl-row" aria-expanded={open} onClick={toggle}>
        <span>{title}</span>
        {date && <small>{date.slice(5, 10).replace("-", ".")}</small>}
      </button>
      {open && <div className="imp-nl-body">{text ?? "불러오는 중…"}</div>}
    </div>
  );
}

/** 결과 한 장 (D039): 어디에 몇 개 들어갔는지 · 확인할 노트 2개씩 · 되돌리기 */
function ResultView({ importId, myProjects, result, busy, onOpen, onAnswer, onUndo, onDone, onAccept }: {
  importId: string; myProjects: { id: string; title: string }[]; result: ImportResult; busy: boolean; onAccept: () => Promise<boolean>;
  onOpen: (projectId: string) => void; onAnswer: (recordId: string, projectId: string) => void; onUndo: () => void; onDone: () => void;
}) {
  const [undoAsk, setUndoAsk] = useState(false);
  const open = result.asks.filter((a) => !a.answered);
  // 아직 정하지 않은 노트가 있는데 다른 곳으로 가려 하면 한 번 묻는다 (D101): 무엇을 확인해야 하는지 모르고 넘어가지 않게
  const router = useRouter();
  const [leave, setLeave] = useState<{ go: () => void } | null>(null);
  const [accepting, setAccepting] = useState(false);
  const asksRef = useRef<HTMLElement>(null);
  const guard = (go: () => void) => (open.length ? setLeave({ go }) : go());
  const focusAsks = () => {
    setLeave(null);
    asksRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    asksRef.current?.classList.remove("nudge");
    void asksRef.current?.offsetWidth;
    asksRef.current?.classList.add("nudge");
  };
  const now = open.slice(0, ASK_AT_ONCE);
  const total = result.created + result.updated;
  return (
    <div className="imp-result">
      <div className="imp-result-head">
        <Icon name="check" />
        <div>
          <b>{total ? `노트 ${total}개를 정리했어요` : "새로 넣을 노트가 없었어요"}</b>
          <small>
            {result.created ? `새 노트 ${result.created}개` : ""}{result.created && result.updated ? " · " : ""}{result.updated ? `바뀐 노트 ${result.updated}개` : ""}
            {result.kept ? ` · 직접 고친 노트 ${result.kept}개는 그대로` : ""}
            {!total && result.unchanged ? `이미 가져온 회고록이에요 (${result.unchanged}개 그대로)` : ""}
          </small>
        </div>
      </div>

      {now.length > 0 && (
        <section ref={asksRef} className="imp-asks" aria-label="확인할 노트">
          <h4>이 노트는 어디 거예요? <span>{open.length > ASK_AT_ONCE ? `${open.length}개 중 ${ASK_AT_ONCE}개` : `${open.length}개`}</span></h4>
          {now.map((a) => (
            <div key={a.record_id} className="imp-ask">
              <AskNote recordId={a.record_id} title={a.title} />
              <p>{a.question}</p>
              <div className="imp-ask-opts">
                {a.options.map((o) => (
                  <button key={o.id} className={"btn sm" + (o.id === a.current ? " primary" : "")} disabled={busy} onClick={() => onAnswer(a.record_id, o.id)}>
                    {o.title}{o.id === a.current && " (지금)"}
                  </button>
                ))}
              </div>
              {/* AI 후보에 없는 내 프로젝트로도 둘 수 있다 (D134) */}
              {(() => {
                const shown = new Set(a.options.map((o) => o.id));
                const others = [...new Map([...myProjects, ...result.projects].map((p) => [p.id, p.title])).entries()]
                  .filter(([pid]) => !shown.has(pid))
                  .sort((x, y) => x[1].localeCompare(y[1], "ko"));
                if (!others.length) return null;
                return (
                  <select className="imp-ask-more" aria-label={`${a.title} — 다른 프로젝트에 두기`} disabled={busy} value="" onChange={(e) => { if (e.target.value) onAnswer(a.record_id, e.target.value); }}>
                    <option value="">다른 프로젝트에 두기…</option>
                    {others.map(([pid, title]) => <option key={pid} value={pid}>{title}</option>)}
                  </select>
                );
              })()}
            </div>
          ))}
        </section>
      )}

      {result.projects.length > 0 && (() => {
        // 팀·개인주제 프로젝트가 주인공. 과목·일반 활동은 한 줄로 접는다 (D045)
        const main = result.projects.filter((p) => !p.classLike);
        const cls = result.projects.filter((p) => p.classLike);
        // 누르면 창 안에서 펼쳐 이번에 들어간 노트를 본다 — 창이 닫히거나 화면이 넘어가지 않게 (D102)
        const row = (p: ImportResult["projects"][number]) => (
          <ProjectRow key={p.id} importId={importId} p={p} onOpen={() => guard(() => onOpen(p.id))} />
        );
        return (
          <section aria-label="정리된 곳">
            <h4 className="imp-sub-h">{main.length ? "프로젝트" : "이렇게 들어갔어요"}</h4>
            <div className="imp-proj-list">{main.map(row)}</div>
            {cls.length > 0 && (
              <details className="imp-cls">
                <summary>과목 수업 · 일반 활동 {cls.length}곳 <small>노트 {cls.reduce((s, p) => s + p.notes, 0)}</small></summary>
                <div className="imp-proj-list">{cls.map(row)}</div>
              </details>
            )}
            <p className="imp-fine">잘못 묶였으면 프로젝트에서 ⋮ 메뉴로 옮기거나, 수정 → '다른 프로젝트와 합치기'를 쓰면 돼요.</p>
          </section>
        );
      })()}

      {leave ? (
        <div className="imp-confirm" role="alertdialog" aria-label="정하지 않은 노트 확인">
          <b>아직 어디 둘지 정하지 않은 노트가 {open.length}개 있어요</b>
          <p>&apos;이대로 진행하기&apos;를 누르면 파란색 &apos;(지금)&apos; 표시된 프로젝트에 그대로 둘게요. 나중에 프로젝트에서 ⋮ 메뉴로 언제든 옮길 수 있어요.</p>
          <div className="modal-actions">
            <button className="btn" disabled={accepting} onClick={focusAsks}>다시 정해 보기</button>
            <button className="btn primary" disabled={accepting} onClick={() => {
              const g = leave.go;
              setAccepting(true);
              void onAccept().then((ok) => { setAccepting(false); if (ok) { setLeave(null); g(); } });
            }}>{accepting ? "정리하는 중…" : "이대로 진행하기"}</button>
          </div>
        </div>
      ) : undoAsk ? (
        <div className="imp-confirm" role="alertdialog" aria-label="되돌리기 확인">
          <p>이번에 <b>새로 만든 노트 {result.created_record_ids.length}개</b>와 비게 되는 새 프로젝트를 지워요. 원래 있던 기록과 직접 고친 노트는 그대로예요.</p>
          <div className="modal-actions">
            <button className="btn" onClick={() => setUndoAsk(false)}>그만두기</button>
            <button className="btn danger" disabled={busy} onClick={onUndo}>{busy ? "지우는 중…" : "되돌리기"}</button>
          </div>
        </div>
      ) : (
        <div className="modal-actions">
          {result.created_record_ids.length > 0 && <button className="btn left ghost" disabled={busy} onClick={() => setUndoAsk(true)}>되돌리기</button>}
          <Link className="btn" href="/graph" onClick={(e) => { if (open.length) { e.preventDefault(); guard(() => { onDone(); router.push("/graph"); }); } else onDone(); }}>추천 보러 가기</Link>
          <button className="btn primary" onClick={() => guard(onDone)}>확인</button>
        </div>
      )}
    </div>
  );
}

/** 서버가 한 번에 동시에 읽는 쪽 수 (lib/server/gcam-import/import.ts PARALLEL × BATCH) */
const READ_AT_ONCE = 24;

function Steps({ phase, view, uploaded }: { phase: Phase; view: { page_count: number | null; pages_done: number } | null; uploaded: boolean }) {
  const total = view?.page_count ?? null;
  const done = view?.pages_done ?? 0;
  const readAll = total !== null && done >= total;
  const at = phase.k === "uploading" || !uploaded ? 0 : !view || !readAll ? 1 : 2;
  const moving = phase.k === "reading" || phase.k === "uploading";

  // 1초마다 다시 그린다: 서버 숫자가 그대로여도 막대가 흘러가게 (D099)
  const [, tick] = useState(0);
  useEffect(() => {
    if (!moving) return;
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [moving]);
  // 읽은 쪽 수가 마지막으로 바뀐 때 · 묶기를 시작한 때
  const [doneAt, setDoneAt] = useState({ done, at: Date.now() });
  if (doneAt.done !== done) setDoneAt({ done, at: Date.now() });
  const grouping = at === 2 && phase.k === "reading";
  const [since, setSince] = useState<number | null>(null);
  if (grouping && since === null) setSince(Date.now());
  if (!grouping && since !== null) setSince(null);

  const now = Date.now();
  // 읽기: 서버는 24쪽을 한꺼번에 끝내고서야 숫자를 올린다 → 지금 읽는 묶음 안에서는 시간으로 조금씩(그 묶음 끝을 넘지 않게)
  const next = total === null ? 0 : Math.min(total, done + READ_AT_ONCE);
  const creep = (next - done) * 0.9 * (1 - Math.exp(-(now - doneAt.at) / 7000));
  const readFrac = total ? Math.min(1, (done + (at === 1 ? creep : 0)) / total) : 0;
  // 묶기는 서버 한 번 호출이라 흐른 시간으로 (보통 10초~1분). 95%에서 멈춘다
  const secs = since ? Math.floor((now - since) / 1000) : 0;
  const groupFrac = Math.min(0.95, 1 - Math.exp(-secs / 25));
  // 단계마다 막대 하나씩 (D099, 사람 지시): 지금 단계는 흘러가고, 끝난 단계는 꽉 찬다. null 이면 막대 없음
  // 끝난 단계에는 막대를 남기지 않는다 (체크 표시로 충분, 사람 지시)
  const upFrac = !uploaded && phase.k === "uploading" ? 0.5 : null;
  const steps = [
    { label: "PDF 올리기", detail: phase.k === "uploading" ? "올리는 중" : uploaded ? "완료" : "", frac: upFrac },
    { label: "글자 읽기", detail: total === null ? (at === 1 ? "쪽수 확인 중" : "") : at === 1 ? `${done} / ${total}쪽 · 한 번에 ${Math.min(READ_AT_ONCE, total)}쪽씩 읽는 중` : `${total}쪽 완료`, frac: at === 1 ? readFrac : null },
    { label: "프로젝트로 묶기", detail: at === 2 ? (secs ? `보통 10초~1분 · ${secs}초째` : "보통 10초~1분") : "", frac: at === 2 ? groupFrac : null },
    { label: "정리해서 저장", detail: "", frac: null as number | null },
  ];

  return (
    <div className="imp-steps">
      <ol>
        {steps.map((s, i) => (
          <li key={s.label} className={i < at ? "done" : i === at ? (phase.k === "error" ? "cur err" : "cur") : ""} aria-current={i === at ? "step" : undefined}>
            <span className="n">{i < at ? <Icon name="check" /> : i + 1}</span>
            <span className="t">
              {s.label}{s.detail && <small>{s.detail}</small>}
              {s.frac !== null && (
                <span className={"imp-sbar" + (i === at && moving ? " live" : "") + (i < at ? " full" : "")} role="progressbar" aria-label={`${s.label} 진행`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(s.frac * 100)}>
                  <i style={{ width: `${Math.round(s.frac * 100)}%` }} />
                </span>
              )}
            </span>
            {i === at && phase.k !== "error" && <span className="spinner" aria-hidden="true" />}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** 모달 위 아무 곳에나 PDF 를 끌어다 놓을 수 있게 한다 */
function DropCatcher({ onFiles }: { onFiles: (files: File[]) => void }) {
  const cb = useRef(onFiles);
  useEffect(() => { cb.current = onFiles; }, [onFiles]);
  useEffect(() => {
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length) cb.current(files);
    };
    document.addEventListener("dragover", over);
    document.addEventListener("drop", drop);
    return () => {
      document.removeEventListener("dragover", over);
      document.removeEventListener("drop", drop);
    };
  }, []);
  return null;
}
