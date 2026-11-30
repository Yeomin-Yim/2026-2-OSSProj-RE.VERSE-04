import { createHash } from "node:crypto";

/** 비교용 정리: NFC → 영문 소문자 → 공백 하나로 */
export function normalize(s: string): string {
  return s.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
}

/** 글의 지문. 본문이 같은지, 문장이 같은지 비교하는 데 쓴다. */
export function hash(s: string): string {
  return createHash("sha256").update(normalize(s)).digest("hex").slice(0, 16);
}

/**
 * 두 글이 거의 같은지 (글자 두 개씩 묶음의 겹침, Dice 계수). 공백은 무시한다.
 * 같은 회고록을 다시 읽으면 OCR 이 글자 몇 개를 다르게 읽는다 — 그 정도 차이로 새 버전을 만들지 않기 위해 (D039).
 */
export function nearlySame(a: string, b: string): boolean {
  const x = a.replace(/\s+/g, ""), y = b.replace(/\s+/g, "");
  if (x === y) return true;
  if (!x.length || !y.length) return false;
  // 허용 차이: 짧은 글은 글자 6개 정도, 긴 글은 3% (문장 하나를 더 쓴 것은 다른 글로 본다)
  const threshold = 1 - Math.max(6 / Math.max(x.length, y.length), 0.03);
  if (Math.min(x.length, y.length) / Math.max(x.length, y.length) < threshold) return false;
  return textSimilarity(x, y) >= threshold;
}

/** 두 글이 얼마나 겹치는지 0~1 (글자 두 개씩 묶음의 Dice 계수, 공백 무시) */
export function textSimilarity(a: string, b: string): number {
  const x = a.replace(/\s+/g, ""), y = b.replace(/\s+/g, "");
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const grams = (s: string) => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) ?? 0) + 1); }
    return m;
  };
  const gx = grams(x), gy = grams(y);
  let both = 0;
  for (const [g, n] of gx) both += Math.min(n, gy.get(g) ?? 0);
  return (2 * both) / (x.length - 1 + y.length - 1);
}
