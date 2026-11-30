// AI 가 쓴 글의 근거 검증 (개요 6항목 · 포트폴리오 초안 공통).
// AI 에게는 "[문장ID] 문장" 형식으로 기록을 보내고, 글마다 근거 문장 ID 를 적게 한다.
// 코드는 그 ID 가 실제로 보낸 문장인지 확인하고, 없는 ID 는 버린다.
// 근거가 하나도 남지 않은 글은 "기록에 없는 내용"으로 보고 비운다.

import type { Sentence } from "./types.ts";

export interface Cited {
  text: string;
  sids: string[];
}

export interface EvidenceRecord {
  title: string;
  recorded_at: string;
  sentences: Sentence[];
  /** 기록 종류 (memo · reflection · document …). 머리줄에 적어 학생이 쓴 글과 팀 문서를 구분하게 한다 */
  kind?: string;
  /** 기록 번호. 같은 날짜면 번호 순으로 (D081) */
  no?: number;
}

const KIND_LABEL: Record<string, string> = {
  memo: "메모", reflection: "회고", meeting: "회의록", document: "문서", slides: "발표자료", result: "결과물", link: "링크", photo: "사진",
};
/** 긴 기록에서 고를 때 한 번에 가져오는 연속 문장 수 (앞뒤 맥락이 끊기지 않게) */
const WINDOW = 4;

const line = (s: Sentence) => `[${s.sid}] ${s.text}`;

/** 기록 하나의 머리줄 몫 (제목 · 날짜 · 종류 · '긴 문서라…') */
const HEADER = 90;
/** 기록 하나에 적어도 이만큼은 줘야 의미가 있다. 이보다 작아지면 오래된 기록부터 뺀다 */
const MIN_SHARE = 400;
/** 기록이 너무 많을 때도 남기는 처음 기록 수 */
const KEEP_FIRST = 3;

/**
 * 몫(글자 수) 안에서 문서 전체에 고르게: 연속 WINDOW 문장 묶음을 같은 간격으로, 각 칸의 가운데에서 뽑는다 —
 * 끝 묶음(결론·결과·회고가 흔히 있는 곳)도 들어간다. 몫을 넘는 묶음은 건너뛰고 다음 묶음을 본다 (D081).
 */
function spread(sentences: Sentence[], budget: number): Sentence[] {
  const windows: Sentence[][] = [];
  for (let i = 0; i < sentences.length; i += WINDOW) windows.push(sentences.slice(i, i + WINDOW));
  if (!windows.length) return [];
  const cost = (w: Sentence[]) => w.reduce((n, s) => n + line(s).length + 1, 0);
  const avg = windows.reduce((n, w) => n + cost(w), 0) / windows.length;
  const take = Math.max(1, Math.min(windows.length, Math.floor(budget / Math.max(avg, 1))));
  const picked = new Set<number>();
  for (let k = 0; k < take; k++) picked.add(Math.min(windows.length - 1, Math.floor(((k + 0.5) * windows.length) / take)));
  const out: Sentence[] = [];
  let used = 0;
  for (const i of [...picked].sort((x, y) => x - y)) {
    if (used + cost(windows[i]) > budget && out.length) continue;
    out.push(...windows[i]);
    used += cost(windows[i]);
  }
  return out;
}

const byTime = (a: EvidenceRecord, b: EvidenceRecord) => a.recorded_at.localeCompare(b.recorded_at) || (a.no ?? 0) - (b.no ?? 0);

/**
 * 기록들을 AI 입력 글로 바꾼다. 오래된 기록부터 시간 순(같은 날이면 기록 번호 순).
 * 글자 수 한도(maxChars)는 기록마다 고르게 나눈다 (D080): 짧은 기록은 통째로, 남는 몫을 긴 기록들이 똑같이 나누고,
 * 몫보다 긴 기록은 문서 전체에서 고르게 일부를 뽑는다. 예전처럼 최신 기록부터 채우면 긴 문서 하나가 한도를 다 차지했다.
 * 기록이 너무 많아 한 기록 몫이 MIN_SHARE 보다 작아지면 처음 기록 몇 개 + 최신 기록만 쓰고, 생략했다고 적는다 (D081).
 */
export function evidenceText(records: EvidenceRecord[], maxChars = 40000): { text: string; known: Set<string> } {
  let withText = records.filter((r) => r.sentences.length);
  // 너무 많으면 처음 기록 몇 개(시작한 계기·문제가 흔히 있는 곳) + 최신 기록을 남기고 가운데를 뺀다. 뺐다는 것은 AI 에게도 알린다
  const maxRecords = Math.max(1, Math.floor(maxChars / (MIN_SHARE + HEADER)));
  let skipped = 0;
  if (withText.length > maxRecords) {
    const sorted = [...withText].sort(byTime);
    const head = Math.min(KEEP_FIRST, maxRecords - 1);
    skipped = sorted.length - maxRecords;
    withText = [...sorted.slice(0, head), ...sorted.slice(sorted.length - (maxRecords - head))];
  }
  const full = new Map(withText.map((r) => [r, r.sentences.reduce((n, s) => n + line(s).length + 1, 0)]));

  // 물 채우기: 작은 것부터 통째로 주고, 남은 몫을 나머지가 똑같이 나눈다. 머리줄 몫은 먼저 뺀다
  const allot = new Map<EvidenceRecord, number>();
  let left = Math.max(0, maxChars - withText.length * HEADER);
  const pending = [...withText].sort((a, b) => full.get(a)! - full.get(b)!);
  while (pending.length) {
    const share = left / pending.length;
    if (full.get(pending[0])! <= share) {
      const r = pending.shift()!;
      allot.set(r, full.get(r)!);
      left -= full.get(r)!;
    } else {
      for (const r of pending) allot.set(r, Math.floor(share));
      break;
    }
  }

  const known = new Set<string>();
  const blocks: string[] = [];
  for (const r of [...withText].sort(byTime)) {
    const whole = allot.get(r)! >= full.get(r)!;
    const chosen = whole ? r.sentences : spread(r.sentences, allot.get(r)!);
    const tags = [r.recorded_at, KIND_LABEL[r.kind ?? ""], whole ? "" : `긴 문서라 ${r.sentences.length}문장 중 ${chosen.length}문장만`].filter(Boolean).join(" · ");
    blocks.push([`## ${r.title} (${tags})`, ...chosen.map(line)].join("\n"));
    for (const s of chosen) known.add(s.sid);
  }
  const note = skipped ? `(기록이 많아 가운데 기록 ${skipped}개는 길이 한도로 생략했다. 생략된 기록에 있을 수 있는 내용은 '없다'고 단정하지 않는다.)\n\n` : "";
  return { text: note + blocks.join("\n\n"), known };
}

/** 없는 근거 ID 는 버리고, 근거가 없는 글은 비운다. problems 는 바로잡은 내역 (품질 확인용) */
export function keepCited<K extends string>(fields: Record<K, Cited>, known: Set<string>, maxLength = 1000) {
  const problems: string[] = [];
  const out = {} as Record<K, Cited>;
  for (const key of Object.keys(fields) as K[]) {
    const { text, sids } = fields[key];
    const valid = [...new Set(sids)].filter((sid) => known.has(sid));
    const bad = sids.filter((sid) => !known.has(sid));
    if (bad.length) problems.push(`${key}: 없는 근거 ${bad.join(", ")}`);
    if (text.trim() && !valid.length) {
      problems.push(`${key}: 근거가 없어 비움`);
      out[key] = { text: "", sids: [] };
    } else {
      out[key] = { text: text.trim().slice(0, maxLength), sids: valid };
    }
  }
  return { fields: out, problems };
}
