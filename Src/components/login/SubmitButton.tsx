"use client";
// 로그인·가입 버튼: 누르는 즉시 "…하는 중" (점 세 개가 차례로) — 서버 응답을 기다리는 동안 (판단기록 D030·D048)
import { useFormStatus } from "react-dom";

export function SubmitButton({ label = "로그인", pendingLabel = "로그인하는 중" }: { label?: string; pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return (
    <button className={`lg-submit${pending ? " pending" : ""}`} disabled={pending} aria-busy={pending}>
      {pending ? (
        <span className="lg-pending">{pendingLabel}<i aria-hidden="true">.</i><i aria-hidden="true">.</i><i aria-hidden="true">.</i></span>
      ) : (
        label
      )}
    </button>
  );
}
