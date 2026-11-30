// 링크 자료를 저장할 때 그 페이지의 제목·소개를 읽어 온다 (D071).
// 서버가 아무 주소나 대신 열어 주는 통로가 되지 않게: http(s)만, 내부망 주소·그쪽 리다이렉트 금지, 5초·512KB 까지.
// 실패하면 null — 저장은 막지 않는다.

import { lookup } from "node:dns/promises";
import { htmlCharset, isPrivateAddress, parseLinkMeta } from "../../core/projects/linkMeta";

const TIMEOUT_MS = 5000;
const MAX_BYTES = 512 * 1024;
const MAX_REDIRECTS = 3;

async function safeUrl(raw: string): Promise<URL | null> {
  let u: URL;
  try { u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : "https://" + raw); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.port && !["80", "443"].includes(u.port)) return null;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) return null;
  try {
    const addrs = await lookup(host, { all: true });
    if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) return null;
  } catch { return null; }
  return u;
}

export async function fetchLinkMeta(raw: string): Promise<{ title: string; description: string } | null> {
  try {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    let url = await safeUrl(raw);
    for (let hop = 0; url && hop <= MAX_REDIRECTS; hop++) {
      const res = await fetch(url, {
        redirect: "manual",
        signal,
        headers: { "user-agent": "Mozilla/5.0 (compatible; RE-Cord link preview)", accept: "text/html,application/xhtml+xml" },
      });
      if (res.status >= 300 && res.status < 400) {
        const next = res.headers.get("location");
        await res.body?.cancel();
        url = next ? await safeUrl(new URL(next, url).toString()) : null;
        continue;
      }
      if (!res.ok || !/html/i.test(res.headers.get("content-type") ?? "")) { await res.body?.cancel(); return null; }

      // 앞부분만 읽는다 (제목·소개는 <head> 에 있다)
      const reader = res.body!.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      while (size < MAX_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.length;
      }
      await reader.cancel().catch(() => {});
      const bytes = new Uint8Array(size);
      let at = 0;
      for (const c of chunks) { bytes.set(c.subarray(0, Math.min(c.length, size - at)), at); at += c.length; if (at >= size) break; }

      const ascii = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));
      let html: string;
      try { html = new TextDecoder(htmlCharset(res.headers.get("content-type"), ascii)).decode(bytes); }
      catch { html = new TextDecoder("utf-8").decode(bytes); }
      const meta = parseLinkMeta(html);
      return meta.title || meta.description ? meta : null;
    }
    return null;
  } catch {
    return null;
  }
}
