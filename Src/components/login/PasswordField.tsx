"use client";
// 비밀번호 칸 + '보기' 단추. 확인 칸을 한 번 더 받는 대신 눈으로 확인 (D048)
import { useState } from "react";

export function PasswordField({ id = "password", label, autoComplete, minLength }: { id?: string; label: string; autoComplete: string; minLength?: number }) {
  const [show, setShow] = useState(false);
  return (
    <div className="lg-field">
      <label htmlFor={id}>{label}</label>
      <div className="lg-pw">
        <input id={id} name={id} type={show ? "text" : "password"} autoComplete={autoComplete} minLength={minLength} required />
        <button type="button" className="lg-pw-toggle" onClick={() => setShow((v) => !v)} aria-pressed={show} aria-controls={id}>{show ? "숨기기" : "보기"}</button>
      </div>
    </div>
  );
}
