// 거캠 가져오기 진행 단계 (D137). 순수 함수. 창의 여러 파일 목록과 진행 칩이 같이 쓴다.
// 막대는 시간으로 흐르지 않는다: 단계 k 에 들어서면 (k-1)/4 에서 시작해, 셀 수 있는 것(전송률·읽은 쪽)만큼만 채운다.

export interface ImportStage {
  /** 1 올리기 · 2 글자 읽기 · 3 프로젝트로 묶기 · 4 정리해서 저장 */
  step: 1 | 2 | 3 | 4;
  label: string;
  detail: string;
  /** 0~100 */
  pct: number;
  done: boolean;
}

export const IMPORT_STEPS = ["PDF 올리기", "글자 읽기", "프로젝트로 묶기", "정리해서 저장"] as const;

export function importStage(b: { status: string; page_count: number | null; pages_done: number }, upload?: number): ImportStage {
  if (upload !== undefined) return { step: 1, label: IMPORT_STEPS[0], detail: `${Math.round(upload)}%`, pct: Math.round(Math.max(0, Math.min(100, upload)) / 4), done: false };
  if (b.status === "saved") return { step: 4, label: "정리 완료", detail: "", pct: 100, done: true };
  if (b.status === "ready" || b.status === "saving") return { step: 4, label: IMPORT_STEPS[3], detail: "거의 다 됐어요", pct: 75, done: false };
  const total = b.page_count;
  if (!total) return { step: 2, label: IMPORT_STEPS[1], detail: "쪽수 확인 중", pct: 25, done: false };
  const done = Math.min(b.pages_done, total);
  if (done < total) return { step: 2, label: IMPORT_STEPS[1], detail: `${done} / ${total}쪽`, pct: Math.round(25 + (25 * done) / total), done: false };
  return { step: 3, label: IMPORT_STEPS[2], detail: "보통 1분 안쪽", pct: 50, done: false };
}

/** '거캐머의하루_도로_2026년2학기_2026-11-30.pdf' → '도로_2026년2학기' (칩에 짧게) */
export function importShortName(fileName: string): string {
  const base = fileName.replace(/\.pdf$/i, "").replace(/^거캐머의\s*하루[_\s-]*/, "");
  const noDate = base.replace(/[_\s-]*\d{4}-\d{2}-\d{2}(\s*\(\d+\))?$/, "");
  return noDate || base || fileName;
}
