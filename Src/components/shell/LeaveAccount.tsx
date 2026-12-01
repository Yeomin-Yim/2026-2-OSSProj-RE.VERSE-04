"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { deleteAccount } from "@/app/login/actions";

/** 회원 탈퇴 (D125, 임시): 사이드바 맨 아래에 눈에 잘 안 띄게. 누르면 한 번 더 묻는다 */
export function LeaveAccount() {
  const [ask, setAsk] = useState(false);
  const [error, action] = useActionState(deleteAccount, null);
  if (!ask) return <button type="button" className="leave-link" onClick={() => setAsk(true)}>회원 탈퇴</button>;
  return (
    <form action={action} className="leave-ask">
      {error && <p className="leave-err" role="alert">{error}</p>}
      <p>탈퇴하면 프로젝트·기록·포트폴리오가 모두 지워지고 되돌릴 수 없어요.</p>
      <div>
        <button type="button" onClick={() => setAsk(false)}>취소</button>
        <LeaveSubmit />
      </div>
    </form>
  );
}

function LeaveSubmit() {
  const { pending } = useFormStatus();
  return <button type="submit" className="danger" disabled={pending}>{pending ? "지우는 중…" : "탈퇴"}</button>;
}
