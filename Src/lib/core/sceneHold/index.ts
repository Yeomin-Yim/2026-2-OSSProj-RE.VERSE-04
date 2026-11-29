// 로딩 장면 최소 노출 시간 (판단기록 D033). 순수 함수.

/** 장면이 나타나기까지 기다리는 시간(ms). CSS 의 .load-scene 지연(0.15s)과 같아야 한다 */
export const SCENE_DELAY_MS = 150;
/** 한 번 나타난 장면을 최소로 보여 줄 시간(ms) */
export const SCENE_MIN_VISIBLE_MS = 800;

/**
 * 장면이 사라지려는 순간, 더 보여 줘야 하는 시간(ms).
 * - 나타나기 전에 끝났으면 0 (장면 없이 바로 내용)
 * - 나타난 지 최소 시간이 안 됐으면 남은 시간
 * - 이미 충분히 보였으면 0
 */
export function sceneHoldMs(elapsedMs: number, delay = SCENE_DELAY_MS, min = SCENE_MIN_VISIBLE_MS): number {
  if (elapsedMs < delay) return 0;
  return Math.max(0, min - (elapsedMs - delay));
}
