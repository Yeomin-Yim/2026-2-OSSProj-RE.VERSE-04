import * as tus from "tus-js-client";

interface UploadTarget { uploadUrl: string; token: string; path: string; mime: string }

export function resumableEndpoint(uploadUrl: string) {
  const url = new URL(uploadUrl);
  if (url.hostname.endsWith(".supabase.co") && !url.hostname.endsWith(".storage.supabase.co")) {
    url.hostname = url.hostname.replace(/\.supabase\.co$/, ".storage.supabase.co");
  }
  // 서명된 업로드 토큰(x-signature)은 /sign 경로에서만 받는다. 일반 경로는 로그인 JWT를 요구해 "Invalid Compact JWS"로 거절된다 (D132)
  return `${url.origin}/storage/v1/upload/resumable/sign`;
}

/** Direct-to-Storage TUS: 6MiB chunks, retry and resume for the same signed path. */
export async function uploadResumable(file: File, target: UploadTarget, onProgress?: (percent: number) => void) {
  const upload = new tus.Upload(file, {
    endpoint: resumableEndpoint(target.uploadUrl),
    headers: { "x-signature": target.token },
    metadata: { bucketName: "records", objectName: target.path, contentType: target.mime },
    chunkSize: 6 * 1024 * 1024,
    retryDelays: [0, 3_000, 5_000, 10_000, 20_000],
    uploadDataDuringCreation: true,
    removeFingerprintOnSuccess: true,
    fingerprint: async () => `records:${target.path}:${file.size}:${file.lastModified}`,
    onProgress: (sent, total) => onProgress?.(Math.round(sent / Math.max(1, total) * 100)),
  });
  const previous = await upload.findPreviousUploads();
  if (previous.length) upload.resumeFromPreviousUpload(previous[0]);
  await new Promise<void>((resolve, reject) => {
    upload.options.onSuccess = () => resolve();
    upload.options.onError = (error) => reject(error);
    upload.start();
  });
}
