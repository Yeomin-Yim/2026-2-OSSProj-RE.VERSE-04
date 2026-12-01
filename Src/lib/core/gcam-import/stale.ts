// 거캠 가져오기 백그라운드 일꾼이 멈췄는지 (D038). 순수 함수.
// 새 칸 없이 imports.updated_at(단계마다 갱신)으로 판단한다.

/** reading 인데 이만큼 진행이 없으면 멈춘 것으로 본다. 가장 긴 단계(묶기)가 40~50초라 넉넉히 */
export const IMPORT_STALE_MS = 120_000;

/** 실패로 표시한 것(draft.failure, D133)은 다시 돌리지 않는다: 학생이 '다시 시도'를 누를 때까지 기다린다 */
export function isImportStale(v: { status: string; updated_at: string; failure?: unknown }, now = Date.now(), staleMs = IMPORT_STALE_MS): boolean {
  if (v.status !== "reading" || v.failure) return false;
  const t = new Date(v.updated_at).getTime();
  return Number.isFinite(t) && now - t > staleMs;
}
