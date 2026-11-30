import { test } from "node:test";
import assert from "node:assert/strict";
import { evidenceText, keepCited, type EvidenceRecord } from "../../lib/core/index.ts";

const rec = (title: string, date: string, ...lines: [string, string][]): EvidenceRecord => ({
  title, recorded_at: date, sentences: lines.map(([sid, text], i) => ({ sid, n: i + 1, text, hash: "" })),
});

test("근거 입력: 오래된 기록부터 시간 순 (D080)", () => {
  const old = rec("첫 회의", "2026-03-01", ["N1·V1·S1", "주제를 정했다."]);
  const mid = rec("설문", "2026-03-10", ["N2·V1·S1", "62명에게 설문했다."]);
  const empty = rec("사진", "2026-03-11");
  const { text, known } = evidenceText([mid, empty, old]);
  assert.ok(text.indexOf("첫 회의") < text.indexOf("설문"));
  assert.ok(text.includes("[N2·V1·S1] 62명에게 설문했다."));
  assert.deepEqual([...known].sort(), ["N1·V1·S1", "N2·V1·S1"]);
});

test("근거 입력: 긴 문서 하나가 한도를 다 차지하지 않는다 — 짧은 기록은 통째로, 긴 문서는 전체에서 고르게 (D080)", () => {
  const long = rec("수행계획서", "2026-11-30", ...Array.from({ length: 400 }, (_, i) => [`N1·V1·S${i + 1}`, `계획 문장 ${i + 1} 입니다.`] as [string, string]));
  const memo = { ...rec("내 역할", "2026-11-30", ["N2·V1·S1", "나는 백엔드를 맡았다."]), kind: "memo" };
  const { text, known } = evidenceText([long, memo], 2000);
  assert.ok(known.has("N2·V1·S1"), "짧은 메모는 통째로 들어간다");
  assert.match(text, /## 내 역할 \(2026-11-30 · 메모\)/);
  assert.match(text, /긴 문서라 400문장 중 \d+문장만/);
  // 긴 문서는 앞부분만이 아니라 뒤쪽 문장도 들어간다
  const picked = [...known].filter((s) => s.startsWith("N1")).map((s) => Number(s.split("S")[1]));
  assert.ok(Math.max(...picked) > 200, "문서 뒤쪽에서도 뽑는다");
  assert.ok(text.length < 2600, "한도를 크게 넘지 않는다");
});

test("근거 검증: 없는 ID 는 버리고, 근거가 없는 글은 비운다", () => {
  const known = new Set(["N1·V1·S1", "N2·V1·S1"]);
  const { fields, problems } = keepCited({
    role: { text: " 설문을 맡았다. ", sids: ["N2·V1·S1", "N9·V1·S1", "N2·V1·S1"] },
    result: { text: "상을 받았다.", sids: ["N9·V9·S9"] },
    reflection: { text: "", sids: [] },
  }, known);
  assert.deepEqual(fields.role, { text: "설문을 맡았다.", sids: ["N2·V1·S1"] });
  assert.deepEqual(fields.result, { text: "", sids: [] });
  assert.deepEqual(fields.reflection, { text: "", sids: [] });
  assert.equal(problems.length, 3);
});

test("근거 입력: 긴 문서의 끝 묶음(결론·회고)도 들어가고, 한도를 넘지 않는다 (D081)", () => {
  const long = rec("보고서", "2026-11-30", ...Array.from({ length: 400 }, (_, i) => [`N1·V1·S${i + 1}`, `보고서 문장 ${i + 1} 입니다.`] as [string, string]));
  const { known, text } = evidenceText([long], 3000);
  const last = Math.max(...[...known].map((s) => Number(s.split("S")[1])));
  assert.ok(last > 380, `끝 근처 문장까지 들어간다 (마지막 ${last})`);
  assert.ok(text.length <= 3000, `한도 ${text.length}`);
});

test("근거 입력: 기록이 아주 많으면 처음 몇 개 + 최신 기록만, 생략했다고 적는다. 같은 날짜는 기록 번호 순 (D081)", () => {
  const many = Array.from({ length: 300 }, (_, i) => ({ ...rec(`기록${i}`, `2026-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`, ...Array.from({ length: 20 }, (_, j) => [`N${i}·V1·S${j + 1}`, "기록 문장이 이 정도 길이로 쭉 이어집니다."] as [string, string])), no: i }));
  const { text } = evidenceText(many, 40000);
  assert.ok(text.length <= 42000, `한도를 크게 넘지 않는다 (${text.length})`);
  assert.ok(text.includes("기록299"), "가장 최근 기록은 들어간다");
  assert.ok(text.includes("## 기록0 "), "처음 기록은 남는다(시작한 계기)");
  assert.ok(!text.includes("## 기록100 "), "가운데 기록은 빠진다");
  assert.match(text, /가운데 기록 \d+개는 길이 한도로 생략/);

  const a = { ...rec("먼저 쓴 계획", "2026-11-30", ["N5·V1·S1", "계획."]), no: 5 };
  const b = { ...rec("나중 메모", "2026-11-30", ["N9·V1·S1", "메모."]), no: 9 };
  const out = evidenceText([b, a]).text;
  assert.ok(out.indexOf("먼저 쓴 계획") < out.indexOf("나중 메모"));
});
