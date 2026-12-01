/** Upload preparation runs in the browser. Never discard readable PDF text to save bytes. */
/** 파일 하나당 한도. Supabase 무료 플랜의 전체 파일 한도(50MB)에 맞춘다 (D132) */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const MAX_IMAGE_EDGE = 2400;
const PDF_OPTIMIZE_LIMIT = 80 * 1024 * 1024;

export interface PreparedUpload {
  file: File;
  originalBytes: number;
  note: string;
}

export function keepSmaller(original: File, candidate: File | null, note: string): PreparedUpload {
  if (!candidate || candidate.size >= original.size * 0.9) {
    return { file: original, originalBytes: original.size, note: "원본 화질과 글자를 유지해 올려요" };
  }
  return { file: candidate, originalBytes: original.size, note };
}

export async function prepareUpload(original: File): Promise<PreparedUpload> {
  if (original.type.startsWith("image/") && original.size > 2 * 1024 * 1024) {
    try {
      const bitmap = await createImageBitmap(original);
      const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) return keepSmaller(original, null, "");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      // Keep the original type and extension. PNG retains transparency; JPEG/WebP use quality 0.82.
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, original.type, 0.82));
      return keepSmaller(original, blob ? new File([blob], original.name, { type: original.type, lastModified: original.lastModified }) : null, "이미지 크기를 줄여 올려요");
    } catch {
      return keepSmaller(original, null, "");
    }
  }
  if (original.type === "application/pdf" || /\.pdf$/i.test(original.name)) {
    // Lossless object-stream rewrite only. Rasterizing pages would erase the text layer and harm evidence/OCR.
    if (original.size < 10 * 1024 * 1024 || original.size > PDF_OPTIMIZE_LIMIT) return keepSmaller(original, null, "");
    try {
      const { PDFDocument } = await import("pdf-lib");
      const doc = await PDFDocument.load(await original.arrayBuffer());
      const bytes = await doc.save({ useObjectStreams: true });
      return keepSmaller(original, new File([new Uint8Array(bytes)], original.name, { type: "application/pdf", lastModified: original.lastModified }), "PDF 구조를 정리해 올려요");
    } catch {
      return keepSmaller(original, null, "");
    }
  }
  return keepSmaller(original, null, "");
}
