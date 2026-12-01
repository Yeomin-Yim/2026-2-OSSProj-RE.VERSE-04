"use client";

import { useEffect, useState } from "react";
import { docxPreview, editRecord, openFile, reextractFile } from "@/app/(app)/projects/actions";
import { groupByPage } from "@/lib/core/sentences.ts";
import { LoadingDots } from "@/components/ui/LoadingDots";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useAction, useToast } from "@/components/ui/Toast";
import { kindLabel, ymd } from "./format";
import type { RecordView } from "./types";

interface Props {
  record: RecordView;
  onClose: () => void;
  /** 있으면 '다른 프로젝트로 옮기기' 버튼을 보여 준다 */
  onMove?: () => void;
}

/**
 * 자료 내용 보기: 유형·날짜·버전 → 본문. '본문 수정'을 누르면 고칠 수 있다.
 * PDF·DOCX 자료는 원본을 먼저 보여 주고, 파일에서 읽은 글은 '분석에 쓰인 글' 탭에 쪽별로 둔다 (D061).
 * 태그는 DB 에 그대로 두고 화면에서만 보여 주지 않는다 (D007 · 그래프·추천·포트폴리오 근거로 계속 쓰인다).
 */
export function NoteModal({ record, onClose, onMove }: Props) {
  const toast = useToast();
  const { pending, run } = useAction();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(record.raw_text);
  const [photo, setPhoto] = useState<{ url?: string; error?: string } | null>(null);
  const [opening, setOpening] = useState(false);

  const isPhoto = record.kind === "photo" && record.has_file;
  const doc = docKind(record.file_mime);
  const [tab, setTab] = useState<"original" | "text">("original");
  /** 원본에서 펼칠 쪽 ('분석에 쓰인 글'에서 쪽 번호를 누르면 바뀐다) */
  const [page, setPage] = useState<number | null>(null);
  const [docx, setDocx] = useState<{ html?: string; error?: string } | null>(null);

  // DOCX 는 원본 탭을 처음 볼 때 서버에서 HTML 로 바꿔 받아 온다
  useEffect(() => {
    if (doc !== "docx" || tab !== "original" || docx) return;
    let alive = true;
    docxPreview(record.id)
      .then((r) => alive && setDocx(r.ok ? { html: r.html } : { error: r.message }))
      .catch(() => alive && setDocx({ error: "문서를 불러오지 못했어요." }));
    return () => { alive = false; };
  }, [doc, tab, docx, record.id]);

  // 사진은 열 때 미리보기 주소(1분 유효)를 받아 온다
  useEffect(() => {
    if (!isPhoto) return;
    let alive = true;
    openFile(record.id)
      .then((r) => alive && setPhoto(r.ok ? { url: r.url } : { error: r.message }))
      .catch(() => alive && setPhoto({ error: "사진을 불러오지 못했어요." }));
    return () => { alive = false; };
  }, [isPhoto, record.id]);

  /** 원본 파일을 새 창으로 연다. 창은 먼저 열어 둔다 (주소를 기다린 뒤 열면 브라우저가 팝업으로 막는다) */
  async function openOriginal() {
    if (opening) return;
    setOpening(true);
    const win = window.open("", "_blank");
    if (win) win.opener = null;
    try {
      const r = await openFile(record.id);
      if (!r.ok) { win?.close(); toast(r.message); return; }
      if (win) win.location.href = r.url;
      else window.location.href = r.url;
    } catch {
      win?.close();
      toast("파일을 열지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setOpening(false);
    }
  }

  if (editing) {
    return (
      <Modal title={record.title} onClose={onClose}>
        <div className="field">
          <label htmlFor="note-edit">본문 · 저장하면 버전 {record.version + 1}이 돼요</label>
          <textarea id="note-edit" value={text} onChange={(e) => setText(e.target.value)} style={{ minHeight: 220 }} />
        </div>
        <div className="modal-actions">
          <button className="btn" onClick={() => setEditing(false)}>취소</button>
          <button
            className="btn primary"
            disabled={pending}
            onClick={() => run(() => editRecord(record.id, text), () => setEditing(false))}
          >
            {pending ? "저장 중…" : "저장"}
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={record.title} onClose={onClose} wide={!!doc}>
      <div className="nv-meta">
        <span>{kindLabel(record.kind)}</span><i className="dot" />
        <span>{ymd(record.recorded_at)}</span><i className="dot" />
        <span>버전 {record.version}</span>
        {record.is_result && <span className="tag-result">결과물</span>}
      </div>
      {isPhoto && (
        <div className="nv-photo">
          {photo?.url ? (
            // eslint-disable-next-line @next/next/no-img-element -- 1분짜리 서명 주소라 next/image 최적화를 쓰지 않는다
            <img src={photo.url} alt={record.title} />
          ) : photo?.error ? (
            <div className="empty-note">{photo.error}</div>
          ) : (
            <div className="nv-loading"><span className="spinner" aria-hidden="true" />사진을 불러오는 중…</div>
          )}
          <p className="hint">사진은 증빙으로 파일만 저장돼요. 사진 속 글자는 읽지 않아 태그가 붙지 않아요.</p>
        </div>
      )}

      {doc ? (
        <>
          <div className="tabs nv-tabs" role="tablist">
            <button role="tab" aria-selected={tab === "original"} className={tab === "original" ? "on" : ""} onClick={() => setTab("original")}>원본</button>
            <button role="tab" aria-selected={tab === "text"} className={tab === "text" ? "on" : ""} onClick={() => setTab("text")}>분석에 쓰인 글</button>
          </div>
          {tab === "original" ? (
            doc === "pdf" ? (
              // 우리 서버 주소로 띄운다: 같은 출처라 만료·차단 문제가 없고 #page 로 쪽을 펼칠 수 있다. 쪽이 바뀌면 새로 연다
              <iframe key={page ?? 0} className="nv-pdf" title={`${record.title} 원본`} src={`/api/records/${record.id}/file${page ? `#page=${page}` : ""}`} />
            ) : docx?.html !== undefined ? (
              docx.html ? <div className="nv-doc" dangerouslySetInnerHTML={{ __html: docx.html }} /> : <div className="empty-note">문서에 보여 줄 내용이 없어요.</div>
            ) : docx?.error ? (
              <div className="empty-note">{docx.error}</div>
            ) : (
              <div className="nv-loading"><span className="spinner" aria-hidden="true" />문서를 불러오는 중…</div>
            )
          ) : (
            <AnalysisText
              record={record}
              canJump={doc === "pdf"}
              onPage={(p) => { setPage(p); setTab("original"); }}
              reread={doc === "pdf" ? { pending, run: () => run(() => reextractFile(record.id)) } : undefined}
            />
          )}
        </>
      ) : record.raw_text ? (
        // 본문만 보여 준다. 앞부분 '미리보기'는 바로 아래 본문과 겹쳐 지웠다 (D035)
        <div className="note-body">{record.raw_text}</div>
      ) : (
        !isPhoto && (
          <div className="empty-note">
            {record.has_file ? "파일에서 글자를 찾지 못했어요 (스캔한 PDF 등). 원본 파일은 열어 볼 수 있어요." : `미리볼 본문이 없는 자료예요 (${kindLabel(record.kind)}).`}
          </div>
        )
      )}
      {record.url && (
        <p className="hint" style={{ marginTop: 8 }}>
          링크: <a href={record.url} target="_blank" rel="noopener noreferrer" className="nv-link">{record.url}</a>
        </p>
      )}

      <div className="modal-actions nv-actions" style={{ marginTop: 16 }}>
        <button className="btn" onClick={() => setEditing(true)}>본문 수정</button>
        {record.has_file && (
          <button className="btn" disabled={opening} onClick={openOriginal}>
            <Icon name="download" />{opening ? "여는 중…" : doc ? "새 창으로 열기" : "원본 파일"}
          </button>
        )}
        {onMove && (
          <button className="btn" onClick={onMove}><Icon name="move" />옮기기</button>
        )}
        <button className="btn primary push" onClick={onClose}>닫기</button>
      </div>
    </Modal>
  );
}

/** 원본을 화면 안에 보여 줄 수 있는 문서 종류 */
function docKind(mime: string | null): "pdf" | "docx" | null {
  if (mime === "application/pdf") return "pdf";
  if (mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "docx";
  return null;
}

/**
 * 파일에서 읽어 분석(태그·연결·근거 문장)에 쓰는 글. 쪽 정보가 있으면 쪽별로 나누고, 쪽 번호를 누르면 원본의 그 쪽을 연다 (D061).
 * 이미 올린 파일은 쪽 정보가 없어 한 덩어리로 보인다.
 */
function AnalysisText({ record, onPage, canJump, reread }: {
  record: RecordView;
  onPage: (page: number) => void;
  canJump: boolean;
  /** 쪽 정보가 없는 예전 PDF 를 원본에서 다시 읽기 */
  reread?: { pending: boolean; run: () => void };
}) {
  const groups = groupByPage(record.sentences);
  const paged = groups.some((g) => g.page !== null);
  if (!record.raw_text && !paged) {
    return <div className="empty-note">파일에서 글자를 찾지 못했어요 (스캔한 PDF 등). 원본은 &lsquo;원본&rsquo; 탭에서 볼 수 있어요.</div>;
  }
  return (
    <>
      <p className="hint nv-hint">파일에서 읽은 글이에요. 태그·연결 그래프·포트폴리오 근거로 쓰여요. 잘못 읽힌 곳은 &lsquo;본문 수정&rsquo;으로 고칠 수 있어요.</p>
      {paged ? (
        <div className="nv-pages">
          {groups.map((g, i) => (
            <section key={i} className="nv-page">
              {g.page !== null && (
                canJump ? (
                  <button className="nv-pno" onClick={() => onPage(g.page!)} title="원본에서 이 쪽 보기">p.{g.page} · 원본 보기</button>
                ) : (
                  <span className="nv-pno">p.{g.page}</span>
                )
              )}
              <div className="note-body">{g.text}</div>
            </section>
          ))}
        </div>
      ) : (
        <>
          {reread && (
            <div className="nv-reread">
              <span>예전에 올린 파일이라 쪽·줄 구분 없이 읽혀 있어요.</span>
              <button className="btn" disabled={reread.pending} onClick={reread.run}>{reread.pending ? <>읽는 중<LoadingDots /></> : "원본에서 다시 읽기"}</button>
            </div>
          )}
          <div className="note-body nv-scroll">{record.raw_text}</div>
        </>
      )}
    </>
  );
}
