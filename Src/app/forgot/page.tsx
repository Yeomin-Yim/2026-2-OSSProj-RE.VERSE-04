import Link from "next/link";
import { LoginStage } from "@/components/login/LoginStage";
import { SubmitButton } from "@/components/login/SubmitButton";
import { requestPasswordReset } from "../login/actions";

/** 비밀번호 찾기: 이메일로 재설정 링크를 보낸다 (로그인 장면 안에서, D048) */
export default async function ForgotPage({ searchParams }: { searchParams: Promise<{ error?: string; sent?: string }> }) {
  const { error, sent } = await searchParams;
  return (
    <LoginStage initialOpen back="/login" retryLine={sent ? "메일함을 확인해 주세요!" : error ? "다시 한 번 확인해 볼까요?" : "괜찮아요, 메일로 다시 정할 수 있어요"}>
      <form action={requestPasswordReset} className="lg-form">
        <h1>비밀번호 찾기</h1>
        <p className="lg-sub">가입한 이메일로 재설정 링크를 보내요</p>
        {sent ? (
          <p className="lg-msg notice">가입한 이메일이라면 재설정 메일이 곧 도착해요. 메일의 링크를 누르면 새 비밀번호를 정할 수 있어요. (스팸함도 확인해 주세요)</p>
        ) : (
          <>
            <div className="lg-field">
              <label htmlFor="email">가입한 이메일</label>
              <input id="email" name="email" type="email" required autoComplete="email" />
            </div>
            {error && <p className="lg-msg error">{error}</p>}
            <SubmitButton label="재설정 메일 받기" pendingLabel="보내는 중" />
          </>
        )}
        <p className="lg-links"><Link href="/find-id">이메일이 기억나지 않아요</Link></p>
        <p className="lg-alt"><Link href="/login">로그인으로 돌아가기</Link></p>
      </form>
    </LoginStage>
  );
}
