import { test } from "node:test";
import assert from "node:assert/strict";
import { ocrPlan, tidyOcrText, OCR_MAX_BYTES } from "../../lib/core/projects/ocrPlan.ts";

test("사진은 한도 안이면 글자를 읽고, 크면 파일만", () => {
  assert.deepEqual(ocrPlan({ kind: "photo", ext: "jpg", bytes: 3_000_000, pages: null, textLength: 0 }), { ocr: true });
  const big = ocrPlan({ kind: "photo", ext: "png", bytes: OCR_MAX_BYTES + 1, pages: null, textLength: 0 });
  assert.equal(big.ocr, false);
  assert.ok(!big.ocr && big.note?.includes("15MB"));
});

test("PDF는 글자 층이 비었을 때(스캔본)만, 10쪽까지", () => {
  assert.deepEqual(ocrPlan({ kind: "document", ext: "pdf", bytes: 1, pages: 3, textLength: 120 }), { ocr: false });
  assert.deepEqual(ocrPlan({ kind: "document", ext: "pdf", bytes: 1, pages: 3, textLength: 0 }), { ocr: true });
  const many = ocrPlan({ kind: "document", ext: "pdf", bytes: 1, pages: 11, textLength: 0 });
  assert.ok(!many.ocr && many.note?.includes("10쪽"));
  assert.deepEqual(ocrPlan({ kind: "document", ext: "docx", bytes: 1, pages: null, textLength: 0 }), { ocr: false });
});

test("읽은 글 정리: 너무 짧으면 글 없음", () => {
  assert.equal(tidyOcrText(" A \n"), "");
  assert.equal(tidyOcrText("발표 회고\n\n\n\n피드백 정리  \n"), "발표 회고\n\n피드백 정리");
});
