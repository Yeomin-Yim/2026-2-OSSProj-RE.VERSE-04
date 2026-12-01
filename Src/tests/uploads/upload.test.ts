import test from "node:test";
import assert from "node:assert/strict";
import { keepSmaller, MAX_UPLOAD_BYTES } from "../../lib/client/uploads/prepareUpload.ts";
import { resumableEndpoint } from "../../lib/client/uploads/resumableUpload.ts";

test("an optimized file must be at least 10% smaller before replacing the original", () => {
  const original = new File([new Uint8Array(100)], "work.pdf", { type: "application/pdf" });
  const marginal = new File([new Uint8Array(95)], "work.pdf", { type: "application/pdf" });
  const useful = new File([new Uint8Array(70)], "work.pdf", { type: "application/pdf" });
  assert.equal(keepSmaller(original, marginal, "optimized").file, original);
  assert.equal(keepSmaller(original, useful, "optimized").file, useful);
  assert.equal(MAX_UPLOAD_BYTES, 50 * 1024 * 1024);
});

test("resumable uploads use Supabase's direct storage host without leaking the signed query", () => {
  assert.equal(
    resumableEndpoint("https://example.supabase.co/storage/v1/object/upload/sign/records/a.pdf?token=private"),
    "https://example.storage.supabase.co/storage/v1/upload/resumable/sign",
  );
});
