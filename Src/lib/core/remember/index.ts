// "로그인 상태 유지" 판단 (판단기록 D027). 쿠키 저장 직전에 옵션을 고친다 — 순수 함수.

/** 해제했을 때 남기는 표시 쿠키. 그 자체도 세션 쿠키라 브라우저를 닫으면 같이 사라진다 */
export const REMEMBER_COOKIE = "rc-remember";

export type CookieOpts = { maxAge?: number; expires?: Date | string | number; [k: string]: unknown };

/** 표시 쿠키 값 → 유지 여부. 표시가 없으면 유지(기본) */
export function shouldRemember(marker: string | undefined): boolean {
  return marker !== "0";
}

/**
 * 유지하지 않을 때: 수명(maxAge·expires)을 빼서 세션 쿠키로.
 * 단, 지우기용 쿠키(maxAge 0 이하 또는 지난 expires)는 그대로 둬야 로그아웃이 된다.
 */
export function sessionCookieOptions<T extends CookieOpts>(options: T | undefined, remember: boolean): T | undefined {
  if (remember || !options) return options;
  const isDelete =
    (typeof options.maxAge === "number" && options.maxAge <= 0) ||
    (options.expires !== undefined && new Date(options.expires as string).getTime() <= Date.now());
  if (isDelete) return options;
  const rest = { ...options };
  delete rest.maxAge;
  delete rest.expires;
  return rest;
}
