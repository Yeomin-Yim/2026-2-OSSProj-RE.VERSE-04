// 링크·메모의 이름을 학생이 비워 두면 만들어 준다 (D050). 내용에 없는 말은 붙이지 않는다.

const MAX = 30;

const cut = (s: string) => (s.length > MAX ? s.slice(0, MAX - 1).trimEnd() + "…" : s);

/** 메모: 첫 줄(빈 줄 건너뜀). 링크: 사이트 이름(www. 뺌) + 마지막 경로 조각 */
export function autoTitle(kind: "link" | "memo", input: { url?: string; text?: string }): string {
  if (kind === "memo") {
    const line = (input.text ?? "").split("\n").map((l) => l.trim()).find(Boolean) ?? "";
    return cut(line) || "메모";
  }
  const raw = (input.url ?? "").trim();
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : "https://" + raw);
    const host = u.hostname.replace(/^www\./, "");
    const last = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() ?? "").replace(/\.[a-z0-9]{2,5}$/i, "");
    return cut(last ? `${host} · ${last}` : host);
  } catch {
    return cut(raw) || "링크";
  }
}
