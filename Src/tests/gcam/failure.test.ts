import { test } from "node:test";
import assert from "node:assert/strict";
import { IMPORT_RETRY_DELAYS_MS, apiRetryDelayMs, importFailureMessage } from "../../lib/core/index.ts";

test("OpenAI 다시 보내기 간격: retry-after 를 따르되 20초를 넘기지 않는다 (D133)", () => {
  assert.equal(apiRetryDelayMs(0, "2"), 2000);
  assert.equal(apiRetryDelayMs(0, "120"), 20_000);
  assert.equal(apiRetryDelayMs(0, null), 1000);
  assert.equal(apiRetryDelayMs(1, "이상한 값"), 3000);
  assert.equal(apiRetryDelayMs(5, undefined), 8000);
});

test("평소 속도는 그대로: 재시도는 실패했을 때만, 한 실행에 최대 20초 (D133)", () => {
  assert.equal(IMPORT_RETRY_DELAYS_MS.reduce((a, b) => a + b, 0), 20_000);
});

test("실패 안내는 다음에 할 일을 알려 주고 기술 오류 문장을 담지 않는다 (D133)", () => {
  for (const missing of [true, false]) {
    const m = importFailureMessage(missing);
    assert.match(m, missing ? /올려 주세요/ : /다시 시도/);
    assert.doesNotMatch(m, /Error|JSON|null|status/i);
  }
});

import { importShortName, importStage } from "../../lib/core/index.ts";

test("진행 단계 n/4: 막대는 단계 시작점에서 셀 수 있는 만큼만 찬다 (D137)", () => {
  assert.deepEqual([importStage({ status: "reading", page_count: null, pages_done: 0 }, 40).step, importStage({ status: "reading", page_count: null, pages_done: 0 }, 40).pct], [1, 10]);
  assert.equal(importStage({ status: "reading", page_count: null, pages_done: 0 }).pct, 25);
  const half = importStage({ status: "reading", page_count: 80, pages_done: 40 });
  assert.equal(half.step, 2); assert.equal(half.pct, 38); assert.equal(half.detail, "40 / 80쪽");
  assert.equal(importStage({ status: "reading", page_count: 80, pages_done: 80 }).step, 3);
  assert.equal(importStage({ status: "reading", page_count: 80, pages_done: 80 }).pct, 50);
  assert.equal(importStage({ status: "saving", page_count: 80, pages_done: 80 }).pct, 75);
  assert.deepEqual([importStage({ status: "saved", page_count: 80, pages_done: 80 }).pct, importStage({ status: "saved", page_count: 80, pages_done: 80 }).done], [100, true]);
});

test("칩에 쓰는 짧은 이름 (D137)", () => {
  assert.equal(importShortName("거캐머의하루_도로_2026년2학기_2026-11-30.pdf"), "도로_2026년2학기");
  assert.equal(importShortName("거캐머의하루_이비_2026년2학기_2026-12-01 (1).pdf"), "이비_2026년2학기");
  assert.equal(importShortName("bgtest.pdf"), "bgtest");
});
