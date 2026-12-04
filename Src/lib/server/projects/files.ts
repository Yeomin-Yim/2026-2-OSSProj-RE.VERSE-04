// 일반 파일 업로드: 파일 1개 = 노트 1개. (거캠 회고록은 자동으로 나누는 별도 기능: lib/server/gcam-import/)
//   글자 PDF·DOCX → 글을 추출해 문장 분리·규칙 태깅까지 (AI 없음)
//   사진(JPG·PNG·WEBP) → 증빙으로 파일만 저장. 설명 생성(캡션)은 하지 않는다
// 브라우저가 Storage 에 직접 올린 뒤(prepareFile → PUT), 서버가 그 파일을 읽어 기록을 만든다(addFile).

import { extractTextItems, getDocumentProxy } from "unpdf";
import mammoth from "mammoth";
import type { Db } from "../auth";
import { addExtractedVersion, createRecord } from "./records";
import { readImages, readPdfPages } from "./readImage";
import { scannedPageJpegs } from "../gcam-import/ocr";
import { OCR_MAX_BYTES, OCR_MAX_PAGES, ocrPlan, tidyOcrText } from "../../core/projects/ocrPlan";
import { pageText } from "../../core/projects/pdfLines";
import { safeLinks } from "../../core/projects/safeLinks";

const BUCKET = "records";
/** record_versions 의 제약과 같다 (쪽수 0007). 글자 수는 자르지 않는다 (D053) */
const MAX_PAGES = 50;

const TYPES = {
  pdf: { mime: "application/pdf", kind: "document" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", kind: "document" },
  jpg: { mime: "image/jpeg", kind: "photo" },
  jpeg: { mime: "image/jpeg", kind: "photo" },
  png: { mime: "image/png", kind: "photo" },
  webp: { mime: "image/webp", kind: "photo" },
} as const;
type Ext = keyof typeof TYPES;

/** 확장자로 종류를 정한다. 받지 않는 파일이면 오류 */
export function fileType(fileName: string) {
  const ext = fileName.split(".").pop()?.toLowerCase() as Ext;
  if (!(ext in TYPES)) throw new Error("PDF, DOCX, JPG, PNG, WEBP 파일만 올릴 수 있어요.");
  return { ext, ...TYPES[ext] };
}

/**
 * 기록 id 를 미리 정하고 업로드 주소를 준다. 경로: {owner}/{record}/1/file.{확장자}
 * (Storage 는 한글 파일 이름을 받지 않아서 원래 이름은 노트 제목으로 남긴다)
 */
export async function prepareFile(db: Db, userId: string, fileName: string) {
  const { ext, mime } = fileType(fileName);
  const recordId = crypto.randomUUID();
  const path = `${userId}/${recordId}/1/file.${ext}`;
  const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error) throw new Error(error.message);
  return { recordId, mime, path, token: data.token, uploadUrl: data.signedUrl };
}

/**
 * 올라간 파일로 노트를 만든다. 돌려주는 note: 화면에 알릴 말 (예: 글자가 없는 PDF)
 * shortcut: 업로드만 하고 addFile 을 부르지 않은 파일은 Storage 에 남는다. 쌓이면 imports 처럼 정리 작업을 둔다.
 */
export async function addFile(db: Db, userId: string, input: { recordId: string; project_id: string; title: string; fileName: string }) {
  const { ext, mime, kind } = fileType(input.fileName);
  const path = `${userId}/${input.recordId}/1/file.${ext}`;
  const { data: blob, error } = await db.storage.from(BUCKET).download(path);
  if (error) throw new Error("올린 파일을 찾지 못했어요. 다시 올려 주세요.");

  const { text, pages, pageTexts, note } = await extract(new Uint8Array(await blob.arrayBuffer()), ext);
  await createRecord(db, {
    id: input.recordId,
    project_id: input.project_id,
    kind,
    title: input.title.trim() || input.fileName,
    text,
    pageTexts,
    file: { file_path: path, file_mime: mime, page_count: pages },
  });
  return { note };
}

/** 기록의 최신 파일 (경로·종류). 내 기록이 아니면 RLS 가 막아 '없음'이 된다 */
export async function latestFile(db: Db, recordId: string) {
  const { data: v, error } = await db
    .from("record_versions")
    .select("file_path, file_mime")
    .eq("record_id", recordId)
    .not("file_path", "is", null)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !v?.file_path) throw new Error("파일이 없는 기록이에요.");
  return { path: v.file_path, mime: v.file_mime ?? "application/octet-stream" };
}

/** 원본 파일을 1분 동안 열 수 있는 주소 (사진 보기·새 창으로 열기). PDF 를 화면 안에 띄울 땐 /api/records/{id}/file 을 쓴다 (D061) */
export async function fileUrl(db: Db, recordId: string) {
  const { path } = await latestFile(db, recordId);
  const { data, error: urlError } = await db.storage.from(BUCKET).createSignedUrl(path, 60);
  if (urlError) throw new Error(urlError.message);
  return data.signedUrl;
}

/** 이미 올린 PDF·DOCX 를 원본에서 다시 읽어 새 버전으로 (D061). 학생이 고친 글은 이전 버전에 남는다 */
export async function reextract(db: Db, recordId: string) {
  const { blob, ext } = await fileBytes(db, recordId);
  if (ext !== "pdf" && ext !== "docx") throw new Error("PDF·DOCX 만 다시 읽을 수 있어요.");
  const { text, pageTexts, note } = await extract(new Uint8Array(await blob.arrayBuffer()), ext);
  if (!text) throw new Error(note ?? "파일에서 글자를 찾지 못했어요.");
  const version = await addExtractedVersion(db, recordId, text, pageTexts);
  return { version };
}

/** 원본 파일 내용 (우리 서버가 대신 내려줄 때) */
export async function fileBytes(db: Db, recordId: string) {
  const { path, mime } = await latestFile(db, recordId);
  const { data, error } = await db.storage.from(BUCKET).download(path);
  if (error) throw new Error("원본 파일을 찾지 못했어요.");
  return { blob: data, mime, ext: path.split(".").pop() ?? "" };
}

/**
 * DOCX 원본을 읽기 좋은 HTML 로 (제목·문단·목록·표 유지). 브라우저는 DOCX 를 직접 보여 주지 못한다 (D061).
 * mammoth 는 글을 이스케이프하지만 링크 주소는 그대로 옮기므로 http(s)·mailto 가 아닌 링크는 지운다.
 */
export async function docxHtml(db: Db, recordId: string) {
  const { blob, ext } = await fileBytes(db, recordId);
  if (ext !== "docx") throw new Error("DOCX 파일이 아니에요.");
  const { value } = await mammoth.convertToHtml({ buffer: Buffer.from(await blob.arrayBuffer()) });
  return safeLinks(value);
}

/** 파일 → 글. 사진·스캔 PDF 는 글자 읽기(OCR)로 (D049). 글자 읽기가 실패해도 파일 저장은 막지 않는다 */
export async function extract(bytes: Uint8Array, ext: Ext): Promise<{ text: string; pages: number | null; pageTexts?: string[]; note?: string }> {
  const kind = TYPES[ext].kind;
  if (kind === "photo") {
    const plan = ocrPlan({ kind, ext, bytes: bytes.length, pages: null, textLength: 0 });
    if (!plan.ocr) return { text: "", pages: null, note: plan.note };
    const text = await readImages([{ mime: TYPES[ext].mime, base64: Buffer.from(bytes).toString("base64") }]).then(tidyOcrText).catch((e) => {
      console.error("사진 글자 읽기 실패:", e instanceof Error ? e.message : e);
      return null;
    });
    if (text === null) return { text: "", pages: null, note: "사진의 글자를 읽지 못해 파일만 저장했어요" };
    return text ? { text, pages: null, note: "사진에서 글자를 읽어 분석에 썼어요" } : { text: "", pages: null, note: "사진에 읽을 글자가 없어 파일만 저장했어요" };
  }

  let text: string;
  let pages: number | null = null;
  let pageTexts: string[] | undefined;
  if (ext === "pdf") {
    // pdf.js 는 받은 버퍼를 가져가 비운다(transfer). 스캔본이면 같은 바이트로 이미지를 다시 꺼내야 해서 복사본을 넘긴다 (D049)
    const pdf = await getDocumentProxy(bytes.slice()).catch(() => {
      throw new Error("PDF를 열 수 없어요. 파일이 손상되었는지 확인해 주세요.");
    });
    pages = pdf.numPages;
    if (pages > MAX_PAGES) throw new Error(`PDF는 ${MAX_PAGES}쪽까지 올릴 수 있어요 (이 파일은 ${pages}쪽). 거캠 회고록이면 "거캠 회고록 가져오기"를 써 주세요.`);
    // 쪽마다 글 조각의 위치로 줄을 되살린다. 쪽 경계는 문장의 page 로 남긴다 (D061)
    pageTexts = (await extractTextItems(pdf)).items.map((items) => clean(pageText(items)));
    text = pageTexts.filter(Boolean).join("\n\n");
  } else {
    const docx = await mammoth.extractRawText({ buffer: Buffer.from(bytes) }).catch(() => {
      throw new Error("DOCX를 열 수 없어요. 파일이 손상되었는지 확인해 주세요.");
    });
    text = docx.value;
  }
  text = clean(text);

  if (!text) return scannedPdf(bytes, pages);
  // 길어도 자르지 않는다: 글 전체가 문장으로 저장돼 분석에 쓰인다 (D053)
  return { text, pages, pageTexts };
}

/** PDF 글에 섞인 제어 문자(특히 NUL)는 DB(Postgres)가 받지 않는다 */
function clean(text: string) {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** 글자 층이 없는 PDF(스캔본): 쪽마다 들어 있는 이미지를 읽는다 (D049) */
async function scannedPdf(bytes: Uint8Array, pages: number | null): Promise<{ text: string; pages: number | null; pageTexts?: string[]; note?: string }> {
  const plain = { text: "", pages, note: "글자가 없는 파일이라 파일만 저장했어요 (스캔한 PDF 등)" };
  const plan = ocrPlan({ kind: "document", ext: "pdf", bytes: bytes.length, pages, textLength: 0 });
  if (!plan.ocr) return { ...plain, note: plan.note ?? plain.note };
  const jpegs = await scannedPageJpegs(bytes, OCR_MAX_PAGES);
  if (!jpegs?.length) {
    // 거캠 회고록과 달리 이미지·도형·글자가 섞인 포트폴리오 PDF. 기존 파일 업로드 완료 흐름은 유지한다.
    // 큰 PDF를 base64로 API에 보내면 서버 메모리·요청 크기가 커져 우선 15MiB까지만 처리한다.
    if (!pages || bytes.length > OCR_MAX_BYTES) return { ...plain, note: "PDF는 저장했지만 글자는 읽지 못했어요. 원본 문서를 DOCX로 올리거나 글을 노트로 추가해 주세요." };
    const pageTexts = await readPdfPages(bytes, pages).then((rows) => rows.map(tidyOcrText)).catch((e) => {
      console.error("복합 PDF 글자 읽기 실패:", e instanceof Error ? e.message : e);
      return null;
    });
    const text = pageTexts?.filter(Boolean).join("\n\n") ?? "";
    return text
      ? { text, pages, pageTexts: pageTexts!, note: "PDF에서 글자를 읽어 분석에 썼어요" }
      : { ...plain, note: "PDF는 저장했지만 글자를 읽지 못했어요. 원본 문서를 DOCX로 올리거나 글을 노트로 추가해 주세요." };
  }
  const text = await readImages(jpegs.map((base64) => ({ mime: "image/jpeg", base64 }))).then(tidyOcrText).catch((e) => {
    console.error("스캔 PDF 글자 읽기 실패:", e instanceof Error ? e.message : e);
    return "";
  });
  return text ? { text, pages, note: "스캔한 PDF에서 글자를 읽어 분석에 썼어요" } : plain;
}
