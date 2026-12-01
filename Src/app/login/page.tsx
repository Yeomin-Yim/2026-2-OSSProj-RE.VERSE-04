import Link from "next/link";
import { LoginStage } from "@/components/login/LoginStage";
import { SubmitButton } from "@/components/login/SubmitButton";
import { login } from "./actions";
import { LinkError } from "@/components/login/LinkError";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string; linkerr?: string }> }) {
  const { error, notice, linkerr } = await searchParams;
  // 오류·안내를 들고 돌아오면 등장 모션 없이 폼이 열린 채로 (D023)
  const retryLine = error || linkerr ? "다시 한 번 확인해 볼까요?" : notice ? "좋아요, 이제 로그인해 볼까요?" : undefined;

  return (
    <LoginStage initialOpen={Boolean(error || notice || linkerr)} retryLine={retryLine}>
      <form action={login} className="lg-form">
        <h1>로그인</h1>
        <p className="lg-sub">오늘의 경험을, 내일의 가능성으로</p>
        <div className="lg-field">
          <label htmlFor="email">이메일</label>
          <input id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div className="lg-field">
          <label htmlFor="password">비밀번호</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required />
        </div>
        <label className="lg-check">
          <input type="checkbox" name="remember" defaultChecked />
          <span className="lg-box" aria-hidden="true" />
          <span className="lg-check-text">로그인 상태 유지</span>
          <small>공용 PC라면 해제하세요</small>
        </label>
        {notice && <p className="lg-msg notice">{notice}</p>}
        {error && <p className="lg-msg error">{error}</p>}
        <SubmitButton />
        {/* 엔터는 로그인이 먼저 받도록 로그인 버튼 뒤에 */}
        {linkerr && <LinkError code={linkerr} hasError={Boolean(error)} />}
        <p className="lg-links"><Link href="/find-id">아이디 찾기</Link><span aria-hidden="true">·</span><Link href="/forgot">비밀번호 찾기</Link></p>
        <p className="lg-alt">처음이신가요? <Link href="/signup">회원가입</Link></p>
      </form>
    </LoginStage>
  );
}
