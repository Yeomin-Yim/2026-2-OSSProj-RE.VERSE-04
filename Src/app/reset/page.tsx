import Link from "next/link";
import { LoginStage } from "@/components/login/LoginStage";
import { SubmitButton } from "@/components/login/SubmitButton";
import { PasswordField } from "@/components/login/PasswordField";
import { resetPassword } from "../login/actions";

/** 새 비밀번호 정하기: 재설정 메일 링크(/auth/confirm?next=/reset)로 로그인된 상태에서 연다 (로그인 장면 안에서, D048) */
export default async function ResetPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <LoginStage initialOpen back="/login" retryLine={error ? "다시 한 번 확인해 볼까요?" : "새 비밀번호만 정하면 끝이에요"}>
      <form action={resetPassword} className="lg-form">
        <h1>새 비밀번호</h1>
        <p className="lg-sub">바꾸면 바로 내 프로젝트로 이동해요</p>
        <PasswordField label="새 비밀번호 (8자 이상)" autoComplete="new-password" minLength={8} />
        {error && <p className="lg-msg error">{error}</p>}
        <SubmitButton label="비밀번호 바꾸기" pendingLabel="바꾸는 중" />
        <p className="lg-alt"><Link href="/forgot">링크가 만료됐나요? 다시 받기</Link></p>
      </form>
    </LoginStage>
  );
}
