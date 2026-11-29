import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { REMEMBER_COOKIE, sessionCookieOptions, shouldRemember } from "@/lib/core/remember";

const PUBLIC_PATHS = ["/login", "/signup", "/auth/", "/forgot", "/find-id"];
/** 로그인한 사람이 오면 메인으로 보낼 화면 (D027) */
const GUEST_ONLY = ["/login", "/signup"];

/** 요청마다 로그인 세션을 갱신하고, 로그인하지 않았으면 /login 으로 보낸다. */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  // "로그인 상태 유지" 해제 표시가 있으면 토큰을 갱신해 다시 쓸 때도 세션 쿠키로 (D027)
  const remember = shouldRemember(request.cookies.get(REMEMBER_COOKIE)?.value);

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          for (const { name, value } of list) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of list) response.cookies.set(name, value, sessionCookieOptions(options, remember));
        },
      },
    },
  );

  // getClaims: 토큰이 만료됐으면 갱신하고, 서명은 서버에서 직접 검증한다 (요청마다 Supabase 왕복 없음)
  const { data } = await supabase.auth.getClaims();
  const isPublic = PUBLIC_PATHS.some((p) => request.nextUrl.pathname.startsWith(p));

  if (!data?.claims && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
  // 로그인한 상태로 로그인·회원가입 화면에 오면 메인으로 (D027)
  if (data?.claims && GUEST_ONLY.some((p) => request.nextUrl.pathname === p || request.nextUrl.pathname.startsWith(p + "/"))) {
    const url = request.nextUrl.clone();
    url.pathname = "/projects";
    url.search = "";
    const redirect = NextResponse.redirect(url);
    // 갱신된 세션 쿠키가 있으면 같이 넘긴다
    for (const c of response.cookies.getAll()) redirect.cookies.set(c);
    return redirect;
  }
  return response;
}
