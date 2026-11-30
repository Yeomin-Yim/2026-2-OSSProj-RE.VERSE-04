// 오전 과목 이름표의 OCR 흔들림 바로잡기 (D102).
// 이름표 글씨가 작아 '글말랩'을 쪽마다 '글맬랩·글랩랩·글말럽·글맵탑…'처럼 읽어서, 읽힌 이름마다 과목 프로젝트가 따로 생겼다.
// 같은 회고록 안에서 한 글자만 다른 이름들을 한 무리로 보고, 가장 많이 나온 이름(이미 있는 프로젝트 이름이면 그것)으로 맞춘다.
// 안전장치: 진짜 다른 과목(국어·영어처럼 한 글자 차이)을 합치지 않도록
//   · 3글자 이상만 · 자모 차이 3 이하 · 바뀌는 쪽은 이번 회고록에서 2번 이하로 나온 이름 · 대표는 3번 이상 나온 이름(또는 기존 프로젝트)

const jamo = (s: string) =>
  [...s].flatMap((ch) => {
    const c = ch.charCodeAt(0) - 0xac00;
    if (c < 0 || c > 11171) return [ch];
    return [String(Math.floor(c / 588)), String(Math.floor((c % 588) / 28) + 100), String((c % 28) + 200)];
  });

function edit(a: string[], b: string[]): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

/** 같은 길이이고 한 글자만 다르며 그 글자의 자모 차이가 3 이하 */
export function nearSubject(a: string, b: string): boolean {
  if (a === b || a.length !== b.length || a.length < 3) return false;
  const diff = [...a].filter((ch, i) => ch !== b[i]).length;
  return diff === 1 && edit(jamo(a), jamo(b)) <= 3;
}

/** 읽힌 과목 이름들(칸마다 하나, 중복 포함) → 바로잡을 이름 표 */
export function canonicalSubjects(seen: string[], existing: string[] = []): Map<string, string> {
  const count = new Map<string, number>();
  for (const s of seen) count.set(s, (count.get(s) ?? 0) + 1);
  const known = new Set(existing.map((t) => t.trim()));
  const names = [...new Set([...count.keys(), ...[...known].filter((t) => t.length >= 3)])];
  // 한 글자 차이로 이어지는 이름들을 한 무리로 (글맵탑 → 글말탑 → 글말랩 처럼 사슬도)
  const parent = new Map(names.map((n) => [n, n]));
  const find = (x: string): string => (parent.get(x) === x ? x : find(parent.get(x)!));
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) if (nearSubject(names[i], names[j])) parent.set(find(names[i]), find(names[j]));
  const score = (n: string) => (known.has(n) ? 1e6 : 0) + (count.get(n) ?? 0);
  const groups = Map.groupBy(names, find);
  const out = new Map<string, string>();
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const rep = members.toSorted((a, b) => score(b) - score(a))[0];
    if (!known.has(rep) && (count.get(rep) ?? 0) < 3) continue;
    for (const m of members) if (m !== rep && (count.get(m) ?? 0) <= 2 && !known.has(m)) out.set(m, rep);
  }
  return out;
}
