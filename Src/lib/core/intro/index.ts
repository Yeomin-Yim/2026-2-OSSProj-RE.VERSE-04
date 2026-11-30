// 로고 인트로를 이미 봤는지 (판단기록 D030 → D088).
// 예전엔 세션 쿠키(브라우저를 닫으면 사라짐)였는데, 크롬 '이전 탭 다시 열기'는 세션 쿠키를 되살려서
// 자동 로그인으로 다시 들어와도 인트로가 안 떴다. 이제는 짧은 쿠키(2분)를 사이트가 열려 있는 동안 계속 연장한다.
//   - 새로고침: 열려 있던 중이라 쿠키가 살아 있음 → 인트로 없음
//   - 탭·브라우저를 닫았다가 다시 들어옴(자동 로그인 포함): 쿠키가 끝나 있음 → 인트로
export const INTRO_COOKIE = "rc-intro";
/** 쿠키 수명(초). 뒤에 숨은 탭은 타이머가 1분에 한 번까지 늦어지므로 그보다 넉넉하게 */
export const INTRO_TTL_S = 120;
/** 연장 간격(ms) */
export const INTRO_REFRESH_MS = 30_000;
/** 클라이언트에서 "지금 열려 있음" 표시 */
export const INTRO_COOKIE_SET = `${INTRO_COOKIE}=1; path=/; Max-Age=${INTRO_TTL_S}; SameSite=Lax`;
