// 링크 페이지 HTML 에서 제목·소개만 꺼낸다 (D071). 페이지에 실제로 적힌 글만 쓰고 지어내지 않는다.

const MAX_TITLE = 60;
const MAX_DESC = 300;

/** HTML 문자 참조(&amp; &#39; &#x2F; …)를 푼다 */
export function decodeEntities(s: string): string {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·", hellip: "…", ndash: "–", mdash: "—" };
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return named[e.toLowerCase()] ?? m;
  });
}

const tidy = (s: string, max: number) => {
  const t = decodeEntities(s).replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
};

/** <meta property|name="key" content="…"> 값 (속성 순서·따옴표 상관없이) */
function meta(html: string, key: string): string {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const name = /\b(?:property|name)\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1];
    if (name?.toLowerCase() !== key) continue;
    const content = /\bcontent\s*=\s*("([^"]*)"|'([^']*)')/i.exec(tag);
    const v = content?.[2] ?? content?.[3];
    if (v?.trim()) return v;
  }
  return "";
}

export function parseLinkMeta(html: string): { title: string; description: string } {
  const head = html.slice(0, 200_000);
  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] ?? "";
  const title = tidy(meta(head, "og:title") || titleTag || meta(head, "twitter:title"), MAX_TITLE);
  const description = tidy(meta(head, "og:description") || meta(head, "description") || meta(head, "twitter:description"), MAX_DESC);
  return { title, description };
}

/** HTML 의 문자 인코딩 (Content-Type 머리 → <meta charset>). 모르면 utf-8 */
export function htmlCharset(contentType: string | null, firstBytes: string): string {
  const fromHeader = /charset=["']?([\w-]+)/i.exec(contentType ?? "")?.[1];
  const fromMeta = /<meta[^>]+charset=["']?([\w-]+)/i.exec(firstBytes)?.[1];
  const cs = (fromHeader || fromMeta || "utf-8").toLowerCase();
  return cs === "ks_c_5601-1987" || cs === "euc_kr" ? "euc-kr" : cs;
}

/** 서버가 열면 안 되는 주소(내부망·자기 자신). IP 문자열 기준 */
export function isPrivateAddress(ip: string): boolean {
  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip.replace(/^::ffff:/i, ""));
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v6 = ip.toLowerCase();
  return v6 === "::" || v6 === "::1" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe80");
}
