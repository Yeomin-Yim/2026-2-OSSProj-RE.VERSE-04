// 포트폴리오 화면에서 '마지막으로 보던 곳' (D107)
//   브라우저 세션 쿠키(창을 닫으면 사라짐)에 단계·프로젝트·시각을 둔다. 서버가 첫 화면을 고를 때 읽는다.
//   마지막 동작 후 PF_PLACE_TTL 이 지나면 '오랜만에 연 것'으로 보고 이어서 할 초안 카드부터 보여 준다.

export const PF_PLACE = "rc-pf";
export const PF_PLACE_TTL = 60 * 60_000;

export type Place = { step: 1 | 2 | 3; cur: string | null; at: number };

export function writePlace(step: number, cur: string | null, now = Date.now()): string {
  return `${step}|${encodeURIComponent(cur ?? "")}|${now}`;
}

export function readPlace(raw: string | undefined, now: number, ttl: number): Place | null {
  if (!raw) return null;
  const [s, c, t] = decodeURIComponent(raw).split("|");
  const step = Number(s), at = Number(t);
  if (![1, 2, 3].includes(step) || !Number.isFinite(at) || now - at > ttl || at > now + 60_000) return null;
  return { step: step as 1 | 2 | 3, cur: c ? decodeURIComponent(c) : null, at };
}

/** 초안을 만든 바탕(프로젝트 제목·기록)의 지문. 바뀌면 편집 화면에서 '기록이 바뀌었어요'를 보여 준다 */
export function basisOf(src: { title: string; records: { id: string; title: string; text: string }[] }): string {
  const s = JSON.stringify([src.title, src.records.map((r) => [r.id, r.title, r.text])]);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + ":" + s.length.toString(36);
}
