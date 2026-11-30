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

/**
 * 쪽마다 나눈 글 → 문장 목록. 문장마다 몇 쪽에서 왔는지(page, 1부터) 적는다 (D061).
 * 번호(n·sid)는 쪽을 넘어 이어진다. 빈 쪽은 건너뛰고 쪽 번호는 원본 그대로 둔다.
 */
export function toPagedSentences(pages: string[], recordNo: number, version: number): Sentence[] {
  const out: Sentence[] = [];
  pages.forEach((page, p) => {
    for (const t of splitLines(page)) {
      const n = out.length + 1;
      out.push({
        sid: sid(recordNo, version, n),
        n,
        text: t.text,
        hash: hash(t.text),
        page: p + 1,
        ...(t.nl && n > 1 ? { nl: true as const } : {}),
      });
    }
  });
  return out;
}

/**
 * 본문을 고친 새 버전에 이전 버전의 쪽 번호를 옮긴다 (D061). 같은 문장(해시)이면 같은 쪽.
 * 같은 문장이 여러 번 나오면 앞에서부터 하나씩 짝짓는다. 새로 쓴 문장은 쪽이 없다.
 */
export function carryPages(next: Sentence[], prev: { hash: string; page?: number }[]): Sentence[] {
  const pool = new Map<string, number[]>();
  for (const s of prev) if (s.page) pool.set(s.hash, [...(pool.get(s.hash) ?? []), s.page]);
  if (!pool.size) return next;
  return next.map((s) => {
    const page = pool.get(s.hash)?.shift();
    return page ? { ...s, page } : s;
  });
}

/** 화면용: 문장을 쪽별로 묶어 글로 만든다. 쪽 정보가 없는 문장은 page=null 묶음 (D061) */
export function groupByPage(sentences: { text: string; nl?: boolean; page?: number }[]): { page: number | null; text: string }[] {
  const out: { page: number | null; items: typeof sentences }[] = [];
  for (const s of sentences) {
    const page = s.page ?? null;
    const last = out[out.length - 1];
    if (last && last.page === page) last.items.push(s);
    else out.push({ page, items: [s] });
  }
  return out.map((g) => ({ page: g.page, text: joinSentences(g.items) }));
}
