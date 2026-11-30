"use client";

// 한 글자씩 나오는 글 (마스코트 대사, D064).
// 화면 읽기 프로그램에는 전체 글을 주고, 한 글자씩 나오는 부분은 숨긴다. '동작 줄이기' 설정이면 바로 전체.

import { useEffect, useState } from "react";

interface Props {
  text: string;
  /** 한 글자 간격(ms) */
  speed?: number;
  /** false 면 아직 시작하지 않는다 (앞 글이 끝나기를 기다릴 때) */
  start?: boolean;
  /** true 면 바로 끝까지 */
  skip?: boolean;
  onDone?: () => void;
}

export function Typewriter({ text, speed = 32, start = true, skip = false, onDone }: Props) {
  const chars = Array.from(text);
  const [n, setN] = useState(0);
  const [reduced, setReduced] = useState(false);
  useEffect(() => { setReduced(window.matchMedia("(prefers-reduced-motion: reduce)").matches); }, []);

  const full = skip || reduced;
  const shown = full ? chars.length : n;
  const done = shown >= chars.length;

  useEffect(() => {
    if (!start || full || done) return;
    // 문장부호 뒤에서는 살짝 쉰다: 말하는 느낌
    const prev = Array.from(text)[n - 1] ?? "";
    const t = setTimeout(() => setN((x) => x + 1), /[.!?,…]/.test(prev) ? speed * 6 : speed);
    return () => clearTimeout(t);
  }, [start, full, done, n, speed, text]);

  useEffect(() => {
    if (start && done) onDone?.();
    // onDone 은 부모가 매번 새로 만들어도 끝났을 때 한 번만 부르면 된다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start, done]);

  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {start ? chars.slice(0, shown).join("") : ""}
        {start && !done && <i className="type-caret" />}
        {/* 아직 안 나온 글은 투명하게 자리만 잡는다: 글이 늘어나며 아래 칸이 밀리지 않게 */}
        {!done && <span className="type-rest">{chars.slice(start ? shown : 0).join("")}</span>}
      </span>
    </>
  );
}
