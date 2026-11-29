// 올린 파일을 글자 읽기(OCR)에 보낼지 정한다 (D049). 순수 함수라 테스트 대상.
//   사진: 크기 한도 안이면 읽는다.  PDF: 글자 층이 비어 있고(스캔본) 쪽 수가 한도 안이면 읽는다.

export const OCR_MAX_PAGES = 10;
export const OCR_MAX_BYTES = 15 * 1024 * 1024;

export type OcrPlan = { ocr: true } | { ocr: false; note?: string };

export function ocrPlan(input: { kind: "document" | "photo"; ext: string; bytes: number; pages: number | null; textLength: number }): OcrPlan {
  if (input.kind === "photo") {
    if (input.bytes > OCR_MAX_BYTES) return { ocr: false, note: "사진이 커서(15MB 넘음) 글자는 읽지 않고 파일만 저장했어요" };
    return { ocr: true };
  }
  if (input.ext !== "pdf" || input.textLength > 0) return { ocr: false };
  if ((input.pages ?? 0) > OCR_MAX_PAGES) return { ocr: false, note: `스캔한 PDF는 ${OCR_MAX_PAGES}쪽까지만 글자를 읽어요. 파일만 저장했어요` };
  return { ocr: true };
}

/** 글자 읽기 결과를 노트 글로: 공백 정리, 너무 짧은 조각(사진 속 간판 한 글자 등)은 글 없음으로 */
export function tidyOcrText(text: string): string {
  const t = text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return t.replace(/\s/g, "").length < 4 ? "" : t;
}
