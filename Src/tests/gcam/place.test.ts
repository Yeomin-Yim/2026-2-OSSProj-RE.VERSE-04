import { test } from "node:test";
import assert from "node:assert/strict";
import { placeUnsure } from "../../lib/core/index.ts";

const note = (title: string, u: string) => ({ title, date: "2026-09-01", unit_ids: [u] });

test("자동 배치: 애매한 노트는 첫 후보 프로젝트에 넣고 확인할 노트로 남긴다", () => {
  const { draft, asks } = placeUnsure({
    projects: [{ title: "비건 지도", notes: [note("설문", "U1")] }],
    unassigned: [
      { ...note("인터뷰", "U2"), kind: "unsure", candidates: ["비건 지도", "나를 찾는 여정"], question: "비건 지도 리서치였나요?" },
      { ...note("발표 준비", "U3"), kind: "unsure", candidates: ["없는 프로젝트"], question: "" },
      { ...note("체육대회", "U4"), kind: "school", candidates: [], question: "" },
    ],
  });
  assert.deepEqual(draft.projects[0].notes.map((n) => n.title), ["설문", "인터뷰"]);
  assert.deepEqual(draft.unassigned.map((n) => n.title), ["발표 준비", "체육대회"], "후보가 이번 초안에 없으면 일반 활동으로");
  assert.equal(asks.length, 2, "학교생활(school)은 묻지 않는다");
  assert.deepEqual(asks[0], { unit: "U2", title: "인터뷰", question: "비건 지도 리서치였나요?", placed: "비건 지도", options: ["비건 지도", "나를 찾는 여정", "일반 활동"] });
  assert.equal(asks[1].placed, "일반 활동");
  assert.equal(asks[1].question, "이 노트는 어느 프로젝트의 기록인가요?");
  assert.deepEqual(asks[1].options, ["일반 활동", "없는 프로젝트"]);
});

test("자동 배치: 원래 초안은 건드리지 않는다", () => {
  const input = { projects: [{ title: "A", notes: [] as ReturnType<typeof note>[] }], unassigned: [{ ...note("x", "U9"), kind: "unsure" as const, candidates: ["A"], question: "" }] };
  placeUnsure(input);
  assert.equal(input.projects[0].notes.length, 0);
  assert.equal(input.unassigned.length, 1);
});

import { nearlySame, textSimilarity } from "../../lib/core/index.ts";

test("다시 읽은 회고록: OCR 이 글자 몇 개만 다르게 읽은 것은 같은 글로 본다", () => {
  const a = "오늘은 팀원들과 설문 문항을 만들었다. 비건 식당 지도에 넣을 정보를 정리하고 역할을 나눴다.";
  assert.equal(nearlySame(a, a.replace("설문", "설믄")), true);
  assert.equal(nearlySame(a, a + "  "), true, "공백 차이");
  assert.equal(nearlySame(a, a + " 다음 주에는 인터뷰를 두 번 더 하기로 했다."), false, "내용이 더해졌으면 다르다");
  assert.equal(nearlySame(a, "완전히 다른 글이다. 체육대회 날 줄다리기를 했다."), false);
  const long = a.repeat(8); // 약 330자
  assert.equal(nearlySame(long, long.replace("역할", "역활").replace("지도", "지두")), true, "긴 글의 OCR 오타 몇 개");
  assert.equal(nearlySame(long, long + " 그리고 다음 회의에서는 발표 순서를 정하고 대본을 나눠 쓰기로 했다."), false, "긴 글에 문장 하나 추가");
});

test("같은 날 같은 칸이라도 다른 학생의 글은 덮어쓰지 않는다 (겹침 0.5 미만 = 다른 노트)", () => {
  const mine = "오늘 수업에서 배운 점 코어랩 국어 시간에 이수 과정, 학습 목표를 안내받고 자원 분쟁에 대해서 생각했다.";
  const other = "배운 점 사회에서는 몸이 힘들고 피곤해서 중간에 쉬고 싶었지만 그냥 수업을 들었다. 자원에 대해 탐구했다.";
  assert.ok(textSimilarity(mine, other) < 0.5);
  assert.ok(textSimilarity(mine, mine.replace("국어", "국에")) > 0.9);
});
