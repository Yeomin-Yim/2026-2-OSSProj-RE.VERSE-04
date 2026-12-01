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
