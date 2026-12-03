// 그날 한 일이 드러나지 않는 짧은 기록인지 ("특별히 없었다", "아파서 못 나옴" 등).
// 사람 정답 102칸 확인(D142·D143): AI 가 이런 칸을 프로젝트 노트로 넣어 프로젝트 기록을 흐렸다 → 코드가 '활동이 없던 날'로 뺀다.

/** 활동이 없던 날을 나타내는 말 */
export const EMPTY_DAY = /아파서|아팠|병\s?조퇴|조퇴|결석|쉬는\s?날|딱히\s?없|특별히\s?(배운\s?(것|점)은?\s?)?없|별로\s?없|한\s?(것|게)\s?없|기록할\s?(것|게)\s?없/u;

const HEADINGS = /배운\s?점|I\s?WISH|I\s?LIKE|TO\.?\s?\S+|오늘 수업에서 배운 점/giu;

/** 소제목을 뺀 본문이 짧고(40자 미만) 활동 없음 말이 있으면 참. 긴 글은 다른 활동이 섞였을 수 있어 건드리지 않는다 */
export function looksEmptyDay(text: string): boolean {
  const body = text.replace(HEADINGS, " ").replace(/\s+/g, " ").trim();
  return body.length < 40 && EMPTY_DAY.test(body);
}
