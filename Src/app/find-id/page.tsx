import Link from "next/link";
import { LoginStage } from "@/components/login/LoginStage";
import { SubmitButton } from "@/components/login/SubmitButton";
import { findLoginId } from "../login/actions";

/** 아이디(이메일) 찾기: 가입할 때 적은 이름으로, 가려진 이메일을 보여 준다 (로그인 장면 안에서, D048) */
export default async function FindIdPage({ searchParams }: { searchParams: Promise<{ error?: string; name?: string; found?: string }> }) {
  const { error, name, found } = await searchParams;
  const emails = found && found !== "-" ? found.split(",") : [];
  const line = emails.length ? "찾았어요!" : found || error ? "다시 한 번 확인해 볼까요?" : "가입할 때 적은 이름이면 돼요";
  return (
    <LoginStage initialOpen back="/login" retryLine={line}>
      <form action={findLoginId} className="lg-form">
        <h1>아이디 찾기</h1>
        <p className="lg-sub">가입할 때 적은 이름으로 이메일을 찾아요</p>
        <div className="lg-field">
          <label htmlFor="name">이름</label>
          <input id="name" name="name" required minLength={2} maxLength={30} defaultValue={name ?? ""} autoComplete="name" />
        </div>
        {error && <p className="lg-msg error">{error}</p>}
        {found && (emails.length ? (
          <div className="lg-found">
            <small>이 이름으로 가입한 이메일</small>
            {emails.map((e) => <b key={e}>{e}</b>)}
          </div>
        ) : (
          <p className="lg-msg error">이 이름으로 가입한 계정을 찾지 못했어요. 이름을 다시 확인해 주세요.</p>
        ))}
        <SubmitButton label="찾기" pendingLabel="찾는 중" />
        <p className="lg-links"><Link href="/login">로그인</Link><span aria-hidden="true">·</span><Link href="/forgot">비밀번호 찾기</Link></p>
      </form>
    </LoginStage>
  );
}
