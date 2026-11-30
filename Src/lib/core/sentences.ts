import { hash } from "./text.ts";
import type { Sentence } from "./types.ts";

const segmenter = new Intl.Segmenter("ko", { granularity: "sentence" });
const MIN_LEN = 2; // 이보다 짧은 조각("-", "1." 등)은 앞 문장에 붙인다

/** 글을 문장으로 나눈다. 줄바꿈과 문장부호에서 끊는다. */
export function splitText(text: string): string[] {
  return splitLines(text).map((x) => x.text);
}

/** splitText 와 같고, 문장이 새 줄에서 시작했는지도 알려 준다 (D053) */
export function splitLines(text: string): { text: string; nl: boolean }[] {
  const out: { text: string; nl: boolean }[] = [];
  for (const line of text.normalize("NFC").split(/\r?\n/)) {
    let first = true;
    for (const { segment } of segmenter.segment(line)) {
      const s = segment.trim();
      if (!s) continue;
      if (s.length < MIN_LEN && out.length) out[out.length - 1].text += " " + s;
      else out.push({ text: s, nl: first });
      first = false;
    }
  }
  return out;
}

/** 문장 목록 → 글. 새 줄 표시가 있으면 줄바꿈, 없으면 띄어쓰기로 잇는다 (D053) */
export function joinSentences(sentences: { text: string; nl?: boolean }[]): string {
  return sentences.map((s, i) => (i === 0 ? "" : s.nl ? "\n" : " ") + s.text).join("");
}

export function sid(recordNo: number, version: number, n: number): string {
  return `N${recordNo}·V${version}·S${n}`;
}

/** record_versions.sentences 에 넣을 문장 목록을 만든다. */
export function toSentences(
  text: string,
  recordNo: number,
  version: number,
  extra: { page?: number; entry_date?: string } = {},
): Sentence[] {
  return splitLines(text).map((t, i) => ({
    sid: sid(recordNo, version, i + 1),
    n: i + 1,
    text: t.text,
    hash: hash(t.text),
    ...extra,
    ...(t.nl && i > 0 ? { nl: true as const } : {}),
  }));
}
