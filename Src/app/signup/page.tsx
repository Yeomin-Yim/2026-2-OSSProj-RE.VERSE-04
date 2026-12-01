import Link from "next/link";
import { LoginStage } from "@/components/login/LoginStage";
import { SubmitButton } from "@/components/login/SubmitButton";
import { PasswordField } from "@/components/login/PasswordField";
import { resendSignupMail, signup, signupEmailSent } from "../login/actions";

/** 회원가입: 로그인과 같은 장면에서 폼이 열린 채로. 확인 메일을 보냈으면 '메일함 확인' 단계 (D048) */
export default async function SignupPage({ searchParams }: { searchParams: Promise<{ error?: string; sent?: string }> }) {
  const { error, sent } = await searchParams;
  const email = sent ? await signupEmailSent() : null;

  if (sent && email) {
    return (
      <LoginStage initialOpen back="/login" retryLine={error ? "다시 한 번 확인해 볼까요?" : "거의 다 왔어요!"}>
        <form action={resendSignupMail} className="lg-form">
          <h1>메일함을 확인해 주세요</h1>
          <p className="lg-sub">메일의 링크를 누르면 바로 시작돼요</p>
          <div className="lg-found">
            <small>확인 메일을 보낸 주소</small>
            <b>{email}</b>
          </div>
          <p className="lg-hint">메일이 안 보이면 <b>스팸함</b>도 봐 주세요. 휴대폰 등 다른 기기에서 링크를 눌러도 확인되고, 그 뒤 로그인하면 돼요.</p>
          {sent === "2" && !error && <p className="lg-msg notice">메일을 한 번 더 보냈어요.</p>}
          {sent === "3" && !error && <p className="lg-msg notice">아직 메일 확인을 안 한 가입이 있어서 확인 메일을 다시 보냈어요. 이미 확인했다면 바로 로그인하면 돼요.</p>}
          {error && <p className="lg-msg error">{error}</p>}
          <SubmitButton label="메일 다시 보내기" pendingLabel="보내는 중" />
          <p className="lg-alt"><Link href="/login">확인했어요 · 로그인하기</Link> · <Link href="/signup">이메일을 잘못 적었어요</Link></p>
        </form>
      </LoginStage>
    );
  }

  return (
    <LoginStage initialOpen back="/login" retryLine={error ? "다시 한 번 확인해 볼까요?" : "반가워요! 세 칸만 적으면 시작해요"}>
      <form action={signup} className="lg-form">
        <h1>회원가입</h1>
        <p className="lg-sub">이름은 포트폴리오 표지에 들어가요</p>
        <div className="lg-field">
          <label htmlFor="name">이름</label>
          <input id="name" name="name" required maxLength={30} autoComplete="name" />
        </div>
        <div className="lg-field">
          <label htmlFor="email">이메일</label>
          <input id="email" name="email" type="email" required autoComplete="email" />
        </div>
        <PasswordField label="비밀번호 (8자 이상)" autoComplete="new-password" minLength={8} />
        {error && <p className="lg-msg error">{error}</p>}
        <SubmitButton label="가입하고 시작하기" pendingLabel="가입하는 중" />
        <p className="lg-alt">이미 계정이 있나요? <Link href="/login">로그인</Link></p>
      </form>
    </LoginStage>
  );
}
