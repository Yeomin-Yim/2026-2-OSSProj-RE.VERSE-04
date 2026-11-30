/** HTML 의 링크(href) 중 http(s)·mailto·# 가 아닌 것(javascript: 등)을 지운다. DOCX 미리보기용 (D061) */
export function safeLinks(html: string): string {
  return html.replace(/\shref\s*=\s*("([^"]*)"|'([^']*)')/gi, (m, _q, a?: string, b?: string) =>
    /^(https?:|mailto:|#)/i.test((a ?? b ?? "").trim()) ? m : "",
  );
}
