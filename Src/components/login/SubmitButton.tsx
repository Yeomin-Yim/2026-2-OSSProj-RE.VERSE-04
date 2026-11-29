"use client";
// 로그인 버튼: 누르는 즉시 "로그인하는 중…" (점 세 개가 차례로) — 서버 응답을 기다리는 동안 (판단기록 D030)
import { useFormStatus } from "react-dom";

export function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button className={`lg-submit${pending ? " pending" : ""}`} disabled={pending} aria-busy={pending}>
      {pending ? (
        <span className="lg-pending">로그인하는 중<i aria-hidden="true">.</i><i aria-hidden="true">.</i><i aria-hidden="true">.</i></span>
      ) : (
        "로그인"
      )}
    </button>
  );
}
