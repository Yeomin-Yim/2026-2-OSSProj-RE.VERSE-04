// "기록 읽는 중 ・・・" 처럼 글 뒤에서 점 세 개가 통통 튄다 (로그인 버튼과 같은 .loading-dots, D116)
export function LoadingDots() {
  return <span className="loading-dots" aria-hidden="true"><i /><i /><i /></span>;
}
