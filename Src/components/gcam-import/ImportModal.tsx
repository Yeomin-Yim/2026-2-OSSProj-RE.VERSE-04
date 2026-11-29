"use client";

// 거캠 회고록 가져오기. 서버 순서는 lib/server/gcam-import/README.md 그대로:
//   ① startImport(파일 이름) → 업로드 주소 → PDF 를 Storage 에 직접 PUT
//   ② runImportInBackground: 읽기·묶기는 서버가 응답 뒤에 끝까지 한다 (D038). 창을 닫아도 된다.
//      열어 두면 pollImport 로 진행률만 본다. 진행 칩(ImportChip)도 같은 방식으로 앱 어디서나 보여 준다.
//   ③ 초안 미리보기·수정 (DraftEditor)   ④ confirmImport(id, 고친 초안) → 저장
// 진행률은 서버가 저장한 pages_done / page_count 만 보여 준다 (화면에서 숫자를 지어내지 않는다).
// 다시 열면 서버의 '아직 저장하지 않은 가져오기'(getActiveImport)를 이어서 연다 — 다른 탭·기기에서도 같다.

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { confirmImport, getActiveImport, getImport, pollImport, runImportInBackground, startImport } from "@/app/(app)/projects/importActions";
import type { Draft } from "@/lib/server/gcam-import/draft";
import type { ImportBrief, ImportView } from "@/lib/server/gcam-import/import";
import { announceImport } from "./ImportChip";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { DraftEditor, needsAnswer, type Removed } from "./DraftEditor";

const MAX_BYTES = 30 * 1024 * 1024; // README: 30MB까지
const MAX_PAGES = 120; // import.ts MAX_PAGES

type Phase =
  | { k: "pick" }
  | { k: "uploading"; fileName: string }
  | { k: "reading" }
  | { k: "error"; message: string; canRetry: boolean }
  | { k: "empty" }
  | { k: "review" }
  | { k: "confirm" }
  | { k: "saving" }
  | { k: "done"; message: string };

interface Props {
  myProjects: { id: string; title: string }[];
  onClose: () => void;
}

const POLL_MS = 3000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function ImportModal({ myProjects, onClose }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>({ k: "pick" });
  const [id, setId] = useState<string | null>(null);
  const [view, setView] = useState<ImportView | null>(null);
  /** 읽는 동안의 진행률 (서버가 저장한 숫자) */
  const [brief, setBrief] = useState<ImportBrief | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removed, setRemoved] = useState<Removed[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const alive = useRef(true);
  const watching = useRef<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  /** 초안이 준비되면 미리보기로 */
  const toReview = useCallback((v: ImportView) => {
    setView(v);
    if (v.status === "saved") { setPhase({ k: "error", message: "이미 저장한 가져오기예요. 새 파일로 다시 시작해 주세요.", canRetry: false }); return; }
    if (v.status === "saving") { setPhase({ k: "error", message: "저장하는 중이에요. 잠시 후 다시 확인해 주세요.", canRetry: true }); return; }
    if (!v.draft) { setPhase({ k: "error", message: "초안을 불러오지 못했어요.", canRetry: true }); return; }
    const d = structuredClone(v.draft);
    setDraft(d);
    setRemoved([]);
    setPhase(d.projects.length || d.unassigned.length ? { k: "review" } : { k: "empty" });
  }, []);

  /** ② 서버가 백그라운드로 읽는 동안 진행률만 본다. 서버가 멈춰 있으면 pollImport 가 다시 돌린다 (D038) */
  const watch = useCallback(async (importId: string) => {
    if (watching.current === importId) return;
    watching.current = importId;
    setPhase({ k: "reading" });
    try {
      while (alive.current && watching.current === importId) {
        const r = await pollImport(importId);
        if (!alive.current || watching.current !== importId) return;
        if (!r.ok) { setPhase({ k: "error", message: r.message, canRetry: true }); return; }
        setBrief(r.import);
        announceImport(r.import);
        if (r.import.status !== "reading") {
          const g = await getImport(importId);
          if (!alive.current) return;
          if (!g.ok) { setPhase({ k: "error", message: g.message, canRetry: true }); return; }
          toReview(g.import);
          return;
        }
        await sleep(POLL_MS);
      }
    } catch {
      if (alive.current) setPhase({ k: "error", message: "서버와 연결이 끊겼어요. 읽기는 서버에서 계속돼요. 다시 시도하면 진행 상황을 다시 불러와요.", canRetry: true });
    } finally {
      if (watching.current === importId) watching.current = null;
    }
  }, [toReview]);

  // 아직 저장하지 않은 가져오기가 있으면 바로 이어서 연다 (다 읽었으면 결과로, 읽는 중이면 진행률로)
  useEffect(() => {
    getActiveImport()
      .then((r) => {
        if (!alive.current || !r.ok || !r.import) return;
        setId(r.import.id);
        setBrief(r.import);
        void watch(r.import.id);
      })
      .catch(() => { /* 못 불러와도 새로 올리면 된다 */ });
  }, [watch]);

  // ① 파일 고르기 → 올리기 → 읽기 시작
  async function begin(file: File) {
    setFileError(null);
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") return setFileError("PDF 파일만 가져올 수 있어요.");
    if (file.size === 0) return setFileError("빈 파일이에요.");
    if (file.size > MAX_BYTES) return setFileError(`30MB까지 올릴 수 있어요. (이 파일은 ${(file.size / 1024 / 1024).toFixed(1)}MB)`);

    setPhase({ k: "uploading", fileName: file.name });
    try {
      const s = await startImport(file.name);
      if (!alive.current) return;
      if (!s.ok) return setPhase({ k: "error", message: s.message, canRetry: false });
      const put = await fetch(s.uploadUrl, { method: "PUT", body: file, headers: { "content-type": "application/pdf" } });
      if (!alive.current) return;
      if (!put.ok) return setPhase({ k: "error", message: `PDF를 올리지 못했어요 (${put.status}). 다시 시도해 주세요.`, canRetry: false });
      setId(s.id);
      setView(null);
      // 바로 알 수 있는 실패(쪽 수 한도 등)만 기다리고, 읽기·묶기는 서버가 알아서 한다
      const run = await runImportInBackground(s.id);
      if (!alive.current) return;
      if (!run.ok) return setPhase({ k: "error", message: run.message, canRetry: false });
      setBrief(run.import);
      announceImport(run.import);
      void watch(s.id);
    } catch {
      if (alive.current) setPhase({ k: "error", message: "PDF를 올리지 못했어요. 인터넷 연결을 확인해 주세요.", canRetry: false });
    }
  }

  function restart() {
    watching.current = null;
    setId(null);
    setBrief(null);
    setView(null);
    setDraft(null);
    setRemoved([]);
    setSaveError(null);
    setPhase({ k: "pick" });
  }

  // ③ → ④ 저장
  function validate(d: Draft): string | null {
    const notes = [...d.projects.flatMap((p) => p.notes), ...d.unassigned];
    if (!notes.length) return "저장할 노트가 없어요. 뺀 노트를 되돌리거나 취소해 주세요.";
    if (notes.some((n) => !n.title.trim())) return "제목이 빈 노트가 있어요. 제목을 적어 주세요.";
    if (d.projects.some((p) => p.notes.length && !p.existing_project_id && !p.title.trim())) return "이름이 빈 프로젝트가 있어요.";
    return null;
  }

  function askSave() {
    if (!draft) return;
    const problem = validate(draft);
    setSaveError(problem);
    if (problem) return;
    if (draft.unassigned.some(needsAnswer)) setPhase({ k: "confirm" });
    else void save();
  }

  async function save() {
    if (!draft || !id || phase.k === "saving") return;
    setPhase({ k: "saving" });
    setSaveError(null);
    // 노트가 없는 프로젝트는 보내지 않는다 (서버도 만들지 않지만 초안을 깔끔하게)
    const payload: Draft = { ...draft, projects: draft.projects.filter((p) => p.notes.length) };
    try {
      const r = await confirmImport(id, payload);
      if (!alive.current) return;
      if (!r.ok) { setSaveError(r.message); setPhase({ k: "review" }); return; }
      announceImport(null);
      setPhase({ k: "done", message: r.message });
      router.refresh();
    } catch {
      if (!alive.current) return;
      setSaveError("저장하지 못했어요. 다시 눌러도 같은 노트가 두 번 생기지 않아요.");
      setPhase({ k: "review" });
    }
  }

  const busy = phase.k === "uploading" || phase.k === "saving";
  const close = () => {
    if (busy) return toast(phase.k === "saving" ? "저장하는 중이에요. 잠시만 기다려 주세요" : "PDF를 올리는 중이에요. 잠시만 기다려 주세요");
    if (phase.k === "reading") toast("다 읽으면 화면 오른쪽 아래에서 알려 드릴게요");
    onClose();
  };

  const wide = phase.k === "review" || phase.k === "confirm" || phase.k === "saving";
  const counts = draft && {
    projects: draft.projects.filter((p) => p.notes.length).length,
    notes: draft.projects.reduce((s, p) => s + p.notes.length, 0) + draft.unassigned.length,
    unassigned: draft.unassigned.filter(needsAnswer).length,
  };

  return (
    <Modal title="거캠 회고록 가져오기" wide={wide} onClose={close}>
      {(phase.k === "uploading" || phase.k === "reading" || phase.k === "error") && <Steps phase={phase} view={brief} uploaded={!!id} />}

      {/* ───── 파일 고르기 */}
      {phase.k === "pick" && (
        <div className="imp-pick">
          <ul className="imp-info">
            <li>거꾸로캠퍼스 <b>&apos;거캐머의 하루&apos;</b>에서 내려받은 <b>PDF</b>를 올려 주세요. ({MAX_PAGES}쪽 · 30MB까지)</li>
            <li>AI(OpenAI)가 글자를 읽고 프로젝트별로 묶어요. <b>올리고 나면 창을 닫아도 돼요.</b> 다 읽으면 화면 오른쪽 아래에서 알려 드려요.</li>
            <li><b>저장하기 전에</b> 결과를 보고 제목을 고치거나 노트를 다른 프로젝트로 옮길 수 있어요.</li>
            <li>기존 기록은 지우지 않아요. 같은 회고록을 다시 가져와도 노트가 두 번 생기지 않아요.</li>
          </ul>
          <button type="button" className="imp-drop" onClick={() => fileInput.current?.click()}>
            <Icon name="upload" />
            <b>PDF 파일 고르기</b>
            <small>또는 여기로 끌어다 놓기</small>
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".pdf,application/pdf"
            hidden
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void begin(f); }}
          />
          <DropCatcher onFile={(f) => void begin(f)} />
          {fileError && <p className="imp-error" role="alert">{fileError}</p>}
          <div className="modal-actions"><button className="btn" onClick={onClose}>취소</button></div>
        </div>
      )}

      {/* ───── 진행 중 · 오류 */}
      {phase.k === "uploading" && <p className="imp-wait" role="status">PDF를 올리고 있어요…</p>}
      {phase.k === "reading" && (
        <>
          <div className="imp-bg" role="status">
            <b>다 올렸어요! 이제 기다리지 않아도 돼요.</b>
            <p>창을 닫고 다른 걸 해도 서버가 끝까지 읽어요. 다 읽으면 화면 오른쪽 아래에서 알려 드릴게요.</p>
          </div>
          <div className="modal-actions">
            <button className="btn left" onClick={restart}>다른 파일로 다시</button>
            <button className="btn primary" onClick={onClose}>닫고 다른 거 하기</button>
          </div>
        </>
      )}
      {phase.k === "error" && (
        <>
          <p className="imp-error" role="alert">{phase.message}</p>
          <div className="modal-actions">
            <button className="btn left" onClick={restart}>새 파일로 시작</button>
            <button className="btn" onClick={onClose}>닫기</button>
            {phase.canRetry && id && <button className="btn primary" onClick={() => void watch(id)}>다시 시도</button>}
          </div>
        </>
      )}

      {/* ───── 빈 결과 */}
      {phase.k === "empty" && (
        <>
          <div className="imp-done warn">
            <Icon name="file" />
            <b>가져올 기록을 찾지 못했어요</b>
            <p>&apos;거캐머의 하루&apos;에서 내려받은 PDF가 맞는지 확인해 주세요. 머리글이나 빈 칸만 있는 파일은 가져오지 않아요.</p>
          </div>
          <div className="modal-actions">
            <button className="btn left" onClick={restart}>다른 파일 고르기</button>
            <button className="btn primary" onClick={onClose}>닫기</button>
          </div>
        </>
      )}

      {/* ───── 미리보기 · 수정 */}
      {(phase.k === "review" || phase.k === "confirm" || phase.k === "saving") && draft && view && counts && (
        <>
          <p className="imp-summary" title={view.file_name}>
            노트 <b>{counts.notes}</b>개를 정리했어요{counts.unassigned ? <> · <b className="warn">{counts.unassigned}</b>개만 골라 주세요</> : null}
          </p>
          <fieldset className="imp-fieldset" disabled={phase.k !== "review"}>
            <DraftEditor
              draft={draft}
              units={view.units}
              myProjects={myProjects}
              removed={removed}
              onChange={(d, r) => { setDraft(d); setRemoved(r); setSaveError(null); }}
            />
          </fieldset>

          <div className="imp-foot">
            {saveError && <p className="imp-error" role="alert">{saveError}</p>}
            {phase.k === "confirm" ? (
              <div className="imp-confirm" role="alertdialog" aria-label="확인 필요 노트">
                <p>
                  아직 고르지 않은 노트 <b>{counts.unassigned}개</b>는 <b>&apos;일반 활동&apos;</b> 프로젝트에 저장돼요. 나중에 옮길 수도 있어요. 이대로 저장할까요?
                </p>
                <div className="modal-actions">
                  <button className="btn" onClick={() => setPhase({ k: "review" })}>돌아가서 고르기</button>
                  <button className="btn primary" onClick={() => void save()}>이대로 저장</button>
                </div>
              </div>
            ) : (
              <div className="modal-actions">
                <button className="btn left" disabled={phase.k === "saving"} onClick={restart}>다른 파일로</button>
                <button className="btn" disabled={phase.k === "saving"} onClick={close}>나중에 하기</button>
                <button className="btn primary" disabled={phase.k === "saving"} onClick={askSave}>
                  {phase.k === "saving" ? <><span className="spinner" aria-hidden="true" />저장하는 중…</> : `노트 ${counts.notes}개 저장하기`}
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {/* ───── 완료 (서버가 성공을 돌려준 뒤에만) */}
      {phase.k === "done" && (
        <>
          <div className="imp-done" role="status">
            <Icon name="check" />
            <b>가져오기를 마쳤어요</b>
            <p>{phase.message}</p>
            <small>프로젝트 연결은 잠시 뒤 다시 계산돼요.</small>
          </div>
          <div className="modal-actions">
            <button className="btn" onClick={() => { onClose(); router.push("/graph"); }}>연결 그래프 보기</button>
            <button className="btn primary" onClick={onClose}>프로젝트 보기</button>
          </div>
        </>
      )}
    </Modal>
  );
}

/** 단계 표시: 올리기 → 글자 읽기(실제 쪽수) → 묶기 → 검토 */
function Steps({ phase, view, uploaded }: { phase: Phase; view: { page_count: number | null; pages_done: number } | null; uploaded: boolean }) {
  const total = view?.page_count ?? null;
  const done = view?.pages_done ?? 0;
  const readAll = total !== null && done >= total;
  const at = phase.k === "uploading" || !uploaded ? 0 : !view || !readAll ? 1 : 2;

  // 묶기는 서버 한 번 호출이라 진행률이 없다: 흐른 시간으로 막대를 채운다 (보통 40~75초, 판단기록 D22). 95%에서 멈춘다
  const grouping = at === 2 && phase.k === "reading";
  const [since, setSince] = useState<number | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!grouping) { setSince(null); return; }
    setSince((s) => s ?? Date.now());
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [grouping]);
  const secs = since ? Math.floor((Date.now() - since) / 1000) : 0;
  const groupPct = Math.min(95, Math.round(100 * (1 - Math.exp(-secs / 30))));

  const steps = [
    { label: "PDF 올리기", detail: phase.k === "uploading" ? "올리는 중" : uploaded ? "완료" : "" },
    { label: "글자 읽기", detail: total === null ? (at === 1 ? "쪽수 확인 중" : "") : `${done} / ${total}쪽` },
    { label: "프로젝트로 묶기", detail: at === 2 ? (secs ? `보통 1분 · ${secs}초` : "보통 1분 걸려요") : "" },
    { label: "검토하고 저장", detail: "" },
  ];

  return (
    <div className="imp-steps">
      <ol>
        {steps.map((s, i) => (
          <li key={s.label} className={i < at ? "done" : i === at ? (phase.k === "error" ? "cur err" : "cur") : ""} aria-current={i === at ? "step" : undefined}>
            <span className="n">{i < at ? <Icon name="check" /> : i + 1}</span>
            <span className="t">{s.label}{s.detail && <small>{s.detail}</small>}</span>
            {i === at && phase.k !== "error" && <span className="spinner" aria-hidden="true" />}
          </li>
        ))}
      </ol>
      {grouping ? (
        <div className="imp-bar group" role="progressbar" aria-label="묶는 중" aria-valuemin={0} aria-valuemax={100} aria-valuenow={groupPct}>
          <i style={{ width: `${groupPct}%` }} />
        </div>
      ) : total !== null && at >= 1 && (
        <div className="imp-bar" role="progressbar" aria-label="읽은 쪽" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
          <i style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
        </div>
      )}
    </div>
  );
}

/** 모달 위 아무 곳에나 PDF 를 끌어다 놓을 수 있게 한다 */
function DropCatcher({ onFile }: { onFile: (f: File) => void }) {
  const cb = useRef(onFile);
  useEffect(() => { cb.current = onFile; }, [onFile]);
  useEffect(() => {
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      const f = e.dataTransfer?.files?.[0];
      if (f) cb.current(f);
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
