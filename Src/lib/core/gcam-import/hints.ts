// 학생이 알려 준 '이번 학기 프로젝트 이름' (D100).
// 묶기 전에 받으면 AI 에게 참고로 주고, 묶기가 시작된 뒤에 받으면 AI 를 다시 부르지 않고 비슷한 제목만 학생의 말로 바꾼다.

/** 입력 정리: 앞뒤 공백·중복 제거, 30자·10개까지 */
export function cleanHints(list: string[]): string[] {
  const out: string[] = [];
  for (const raw of list) {
    const t = raw.replace(/\s+/g, " ").trim().slice(0, 30);
    if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
  }
  return out.slice(0, 10);
}

const STOP = /(팀\s*)?프로젝트|활동|팀|개인|주제/g;
const bigrams = (s: string) => {
  const t = s.toLowerCase().replace(STOP, "").replace(/[^0-9a-z가-힣]/g, "");
  const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  if (t.length === 1) out.add(t);
  return out;
};
/** 두 이름이 얼마나 닮았나 (0~1): 공통 2글자 조각 / 짧은 쪽 조각 수. '프로젝트·팀' 같은 흔한 말은 뺀다 */
export function nameSimilarity(a: string, b: string): number {
  const x = bigrams(a), y = bigrams(b);
  if (!x.size || !y.size) return 0;
  let common = 0;
  for (const g of x) if (y.has(g)) common++;
  return common / Math.min(x.size, y.size);
}

/**
 * 제목 → 학생이 적은 이름. 한 이름은 한 제목에만, 가장 닮은 짝부터. 닮음이 기준(0.5) 미만이면 바꾸지 않는다.
 * (근거 없이 이름을 갖다 붙이지 않게: 바꾸는 건 이름뿐이고, 묶음은 그대로다)
 */
export function matchHints(titles: string[], hints: string[], min = 0.5): Map<string, string> {
  const pairs = titles.flatMap((t) => hints.map((h) => ({ t, h, s: nameSimilarity(t, h) }))).filter((p) => p.s >= min).sort((a, b) => b.s - a.s);
  const out = new Map<string, string>();
  const used = new Set<string>();
  for (const p of pairs) {
    if (out.has(p.t) || used.has(p.h) || p.t === p.h) continue;
    out.set(p.t, p.h);
    used.add(p.h);
  }
  return out;
}
