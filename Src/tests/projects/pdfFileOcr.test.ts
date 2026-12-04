import { test } from "node:test";
import assert from "node:assert/strict";
import { readPdfPages } from "../../lib/server/projects/readImage.ts";

function mockResponse(pages: { page: number; text: string }[]) {
  return new Response(JSON.stringify({
    status: "completed",
    output: [{ content: [{ type: "output_text", text: JSON.stringify({ pages }) }] }],
    usage: { input_tokens: 10, output_tokens: 10 },
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

test("복합 PDF는 input_file로 보내고, OCR 페이지를 원래 순서로 돌려준다", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  let capturedBody = "";
  process.env.OPENAI_API_KEY = "test-only";
  globalThis.fetch = async (_url, init) => {
    capturedBody = String(init?.body);
    return mockResponse([{ page: 2, text: "두 번째 쪽" }, { page: 1, text: "첫 번째 쪽" }]);
  };
  try {
    assert.deepEqual(await readPdfPages(new Uint8Array([1, 2, 3]), 2), ["첫 번째 쪽", "두 번째 쪽"]);
    const request = JSON.parse(capturedBody) as { input: { content: { type: string; file_data?: string; detail?: string }[] }[] };
    const input = request.input;
    assert.equal(input[0].content[0].type, "input_file");
    assert.equal(input[0].content[0].file_data, "data:application/pdf;base64,AQID");
    assert.equal(input[0].content[0].detail, "high");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  }
});

test("OCR 응답에서 페이지가 빠지면 부분 결과를 저장하지 않는다", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-only";
  globalThis.fetch = async () => mockResponse([{ page: 1, text: "첫 쪽" }]);
  try {
    await assert.rejects(() => readPdfPages(new Uint8Array([1]), 2), /페이지 수/);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  }
});
