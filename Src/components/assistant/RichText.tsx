"use client";

// 도우미 답 글: **굵게** · "- " 목록 · 줄바꿈만 그린다 (HTML 을 넣지 않고 React 노드로, D115)
import { Fragment } from "react";

function inline(line: string, key: string) {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) => (p.startsWith("**") && p.endsWith("**") && p.length > 4
    ? <b key={key + i}>{p.slice(2, -2)}</b>
    : <Fragment key={key + i}>{p.replace(/\*\*/g, "")}</Fragment>));
}

export function RichText({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const out: React.ReactNode[] = [];
  let list: string[] = [];
  const flush = (k: number) => {
    if (!list.length) return;
    out.push(<ul key={"u" + k}>{list.map((l, i) => <li key={i}>{inline(l, `l${k}-${i}-`)}</li>)}</ul>);
    list = [];
  };
  lines.forEach((raw, i) => {
    const l = raw.trimEnd();
    const m = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(l);
    if (m) { list.push(m[1]); return; }
    flush(i);
    if (l.trim()) out.push(<p key={"p" + i}>{inline(l.replace(/^#+\s*/, ""), `p${i}-`)}</p>);
  });
  flush(lines.length);
  return <>{out}</>;
}
