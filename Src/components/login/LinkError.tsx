"use client";

import { useEffect, useState } from "react";
import { resendSignupMailTo } from "@/app/login/actions";

/**
 * 가입 확인 링크가 거절됐을 때(D124). Supabase 는 이유를 주소의 # 뒤(#error_code=otp_expired)에 붙여서 서버가 못 읽으므로
 * 여기서 읽어 안내한다. 같은 폼의 이메일 칸으로 확인 메일을 다시 받을 수 있게 한다.
 */
export function LinkError({ code, hasError }: { code: string; hasError: boolean }) {
  const [reason, setReason] = useState(code);
  useEffect(() => {
    const h = new URLSearchParams(window.location.hash.slice(1));
    const c = h.get("error_code") ?? h.get("error");
    if (c) setReason(c);
  }, []);
  const expired = /expired|access_denied|invalid/i.test(reason);
  return (
    <div className="lg-msg notice lg-linkerr">
      {!hasError && (
        <p>
          {expired
            ? "이 확인 링크는 만료됐거나 이미 쓰였어요. 확인 메일을 여러 번 받았다면 가장 마지막 메일의 링크만 열려요."
            : "확인 링크를 처리하지 못했어요."}{" "}
          먼저 로그인해 보고, 안 되면 위 이메일 칸에 가입한 이메일을 적고 아래 버튼을 눌러 주세요.
        </p>
      )}
      <button type="submit" formAction={resendSignupMailTo} formNoValidate className="lg-linkerr-btn">확인 메일 다시 받기</button>
    </div>
  );
}
