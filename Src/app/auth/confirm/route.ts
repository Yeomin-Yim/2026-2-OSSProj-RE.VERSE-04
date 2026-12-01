import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

/**
 * 가입 확인·비밀번호 재설정 메일의 링크가 돌아오는 곳. 세션을 만든 뒤 next(우리 사이트 안의 경로만) 또는 프로젝트 화면으로 보낸다.
 *   ?code=…                     Supabase 기본 메일 템플릿 (같은 브라우저에서 열어야 함)
 *   ?token_hash=…&type=email    메일 템플릿을 {{ .TokenHash }} 방식으로 바꾼 경우 (다른 브라우저에서도 됨)
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const supabase = await createClient();

  // Supabase 가 링크를 거절하며 돌려보낸 경우 (?error=…&error_code=otp_expired 등)
  const sbError = url.searchParams.get("error_code") ?? url.searchParams.get("error");

  const { error } = sbError
    ? { error: new Error(sbError) }
    : code
      ? await supabase.auth.exchangeCodeForSession(code)
      : tokenHash
        ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type: (url.searchParams.get("type") ?? "email") as EmailOtpType })
        : { error: new Error("확인 정보가 없어요") };

  // next 는 "/reset" 처럼 우리 사이트 안의 경로만 받는다 (다른 사이트로 보내는 링크를 막는다)
  const next = url.searchParams.get("next") ?? "";
  const safeNext = /^\/[a-z-]+$/.test(next) ? next : "/projects";
  const to = url.clone();
  to.search = "";
  if (error) {
    to.pathname = "/login";
    const expired = /expired|otp_expired|invalid|access_denied/i.test(sbError ?? "");
    if (safeNext === "/reset") {
      to.searchParams.set("error", "재설정 링크가 만료되었거나 다른 브라우저에서 열렸어요. 비밀번호 찾기를 다시 해 주세요.");
    } else if (code && !sbError) {
      // ?code= 방식(D123): 링크를 누른 순간 Supabase 에서 이메일 확인은 끝났다. 가입한 브라우저가 아니라(휴대폰 메일 앱 등)
      // 우리 쪽 세션 만들기만 실패한 것이라, 실패가 아니라 '확인 완료 → 로그인' 으로 안내한다
      to.searchParams.set("notice", "이메일 확인이 끝났어요. 가입한 이메일과 비밀번호로 로그인해 주세요.");
    } else if (expired || (!code && !tokenHash)) {
      // ?code= 방식에서 Supabase 가 거절하면 이유를 주소 #error_code=… 에 붙여 보낸다(서버는 못 읽음) → 로그인 화면이 읽어 안내하고 다시 받기 버튼을 보인다
      to.searchParams.set("linkerr", expired ? "otp_expired" : "1");
    } else {
      to.searchParams.set("error", expired
        ? "확인 링크가 만료됐어요. 로그인해 보고, 안 되면 가입 화면에서 확인 메일을 다시 받아 주세요."
        : "확인 링크를 처리하지 못했어요. 로그인해 보고, 안 되면 다시 가입해 주세요.");
    }
  } else {
    to.pathname = safeNext;
  }
  return NextResponse.redirect(to);
}
