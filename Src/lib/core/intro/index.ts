// 로고 인트로를 이미 봤는지: 세션 쿠키(브라우저를 닫으면 사라짐). 서버가 읽고 인트로를 그릴지 정한다 (판단기록 D030)
export const INTRO_COOKIE = "rc-intro";
/** 클라이언트에서 "봤음" 표시 (만료 없음 = 세션 쿠키) */
export const INTRO_COOKIE_SET = `${INTRO_COOKIE}=1; path=/; SameSite=Lax`;
