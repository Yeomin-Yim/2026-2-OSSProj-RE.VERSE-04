"use server";

import { cookies, headers } from "next/headers";
import { REMEMBER_COOKIE } from "@/lib/core/remember";
import { orderProjects } from "@/lib/core/projects/order";
import { listProjects } from "@/lib/server/projects/projects";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function login(formData: FormData) {
  // "로그인 상태 유지" (기본 켬). 해제하면 표시 쿠키(세션 쿠키)를 남기고 인증 쿠키도 세션 쿠키로 (D027)
  const remember = formData.get("remember") === "on";
  const cookieStore = await cookies();
  if (remember) cookieStore.delete(REMEMBER_COOKIE);
  else cookieStore.set(REMEMBER_COOKIE, "0", { path: "/", sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production" });
  const supabase = await createClient({ remember });
  const { error } = await supabase.auth.signInWithPassword({
    email: String(formData.get("email")),
    password: String(formData.get("password")),
  });

  if (error) redirect("/login?error=" + encodeURIComponent("이메일 또는 비밀번호가 맞지 않습니다."));
  // /projects 를 거치면 화면을 두 번 그린다 → 같은 규칙(orderProjects)으로 첫 프로젝트에 바로 (D030)
  redirect(await firstProjectPath(supabase));
}

async function firstProjectPath(supabase: Awaited<ReturnType<typeof createClient>>): Promise<string> {
  try {
    const { main, other } = orderProjects(await listProjects(supabase));
    const first = main[0] ?? other[0];
    return first ? `/projects/${first.id}` : "/projects";
  } catch {
    return "/projects";
  }
}

/** 회원가입. 이름은 가입 트리거(handle_new_user)가 profiles.name 에 넣는다 */
export async function signup(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const back = (msg: string) => redirect("/signup?error=" + encodeURIComponent(msg));

  if (!name || !email) back("이름과 이메일을 적어 주세요.");
  if (password.length < 8) back("비밀번호는 8자 이상으로 적어 주세요.");
  // 확인 칸은 '보기' 단추로 바뀌었다(D048). 옛 폼처럼 확인 칸이 오면 그때만 비교
  const confirm = formData.get("password2");
  if (confirm !== null && password !== String(confirm)) back("비밀번호 확인이 같지 않아요.");

  const supabase = await createClient();
  const origin = await siteUrl();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { name }, emailRedirectTo: `${origin}/auth/confirm` },
  });
  const already = error ? /registered|exists/i.test(error.message) : !data.session && !data.user?.identities?.length;
  if (error && !already) {
    console.error("회원가입 실패:", error.message);
    back("가입하지 못했어요. 잠시 후 다시 시도해 주세요.");
  }
  // '이미 가입'이어도 메일 확인을 안 한 가입일 수 있다 (D123): 확인 메일을 다시 보내 보고, 보내지면 메일 확인 화면으로.
  //   확인까지 끝난 계정이면 보내기가 거절되므로 그때만 '이미 가입' 안내
  if (already) {
    const { error: resendError } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: `${origin}/auth/confirm` } });
    if (!resendError) {
      await rememberSignupEmail(email);
      redirect("/signup?sent=3");
    }
    console.info("가입: 이미 있는 이메일 · 다시 보내기 결과:", resendError.message);
    if (/rate|seconds/i.test(resendError.message)) back("조금 전에 확인 메일을 보냈어요. 메일함(스팸함 포함)을 확인하고, 1분쯤 뒤에 다시 시도해 주세요.");
    back("이미 가입을 마친 이메일이에요. 로그인하거나, 비밀번호가 기억나지 않으면 비밀번호 찾기를 해 주세요.");
  }
  // 이메일 확인을 켜 둔 경우: 세션 없이 확인 메일만 간다
  if (!data.session) {
    await rememberSignupEmail(email);
    redirect("/signup?sent=1");
  }
  redirect("/projects");
}

// 가입 확인 메일을 보낸 주소: '메일함 확인' 단계에서 보여 주고 다시 보낼 때 쓴다. URL 에 이메일을 남기지 않으려고 쿠키로 (D048)
const SIGNUP_EMAIL_COOKIE = "rc_signup_email";
async function rememberSignupEmail(email: string) {
  (await cookies()).set(SIGNUP_EMAIL_COOKIE, email, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60, path: "/signup" });
}
export async function signupEmailSent(): Promise<string | null> {
  return (await cookies()).get(SIGNUP_EMAIL_COOKIE)?.value ?? null;
}

/** 로그인 화면에서 적은 이메일로 가입 확인 메일 다시 보내기 (확인 링크가 만료됐을 때, D124) */
export async function resendSignupMailTo(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const back = (m: string) => redirect("/login?linkerr=otp_expired&error=" + encodeURIComponent(m));
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) back("위 이메일 칸에 가입한 이메일을 적고 다시 눌러 주세요.");
  const supabase = await createClient();
  const origin = await siteUrl();
  const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: `${origin}/auth/confirm` } });
  if (error) {
    console.info("로그인 화면 다시 보내기:", error.message);
    if (/rate|seconds/i.test(error.message)) back("조금 전에 보냈어요. 메일함(스팸함 포함)을 보고, 1분쯤 뒤에 다시 눌러 주세요.");
    back("보내지 못했어요. 이미 확인을 마친 계정이면 그냥 로그인하면 돼요.");
  }
  await rememberSignupEmail(email);
  redirect("/signup?sent=2");
}

/** 가입 확인 메일 다시 보내기 */
export async function resendSignupMail() {
  const email = await signupEmailSent();
  if (!email) redirect("/signup?error=" + encodeURIComponent("다시 보낼 주소를 찾지 못했어요. 한 번 더 가입해 주세요."));
  const supabase = await createClient();
  const origin = await siteUrl();
  const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: `${origin}/auth/confirm` } });
  if (error) {
    console.error("가입 메일 다시 보내기 실패:", error.message);
    redirect("/signup?sent=1&error=" + encodeURIComponent(/rate|seconds/i.test(error.message) ? "조금 전에 보냈어요. 1분쯤 뒤에 다시 눌러 주세요." : "보내지 못했어요. 잠시 후 다시 시도해 주세요."));
  }
  redirect("/signup?sent=2");
}

/** 회원 탈퇴 (D125, 임시). DB 함수 delete_my_account (supabase/migrations/0016) 가 본인 계정과 모든 데이터를 지운다 */
export async function deleteAccount(_prev?: string | null): Promise<string | null> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return "로그인 정보가 없어요. 새로고침한 뒤 다시 눌러 주세요.";
  const { error } = await supabase.rpc("delete_my_account");
  if (error) {
    // 실패 이유를 화면에 그대로 보여 준다 (임시 기능이라 원인 확인이 먼저)
    console.error("회원 탈퇴 실패:", error.code, error.message);
    if (/schema cache|does not exist|PGRST202/i.test(`${error.code} ${error.message}`)) return "DB에 탈퇴 함수가 아직 없어요. SQL Editor 에서 0016_delete_account.sql 을 실행해 주세요.";
    return `탈퇴하지 못했어요: ${error.message}`;
  }
  // 정말 지워졌는지 한 번 더 확인
  const { data: still } = await supabase.from("profiles").select("id").eq("id", user.id).maybeSingle();
  if (still) return "계정이 아직 남아 있어요. 0016_delete_account.sql 을 다시 실행해 주세요.";
  await supabase.auth.signOut().catch(() => undefined);
  (await cookies()).delete(REMEMBER_COOKIE);
  redirect("/login?notice=" + encodeURIComponent("탈퇴했어요. 같은 이메일로 다시 가입할 수 있어요."));
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

/** 비밀번호 찾기: 재설정 메일을 보낸다. 가입 여부는 알려 주지 않는다 (다른 사람이 가입 여부를 알아내지 못하게) */
export async function requestPasswordReset(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) redirect("/forgot?error=" + encodeURIComponent("이메일을 적어 주세요."));
  const supabase = await createClient();
  const origin = await siteUrl();
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${origin}/auth/confirm?next=/reset` });
  if (error) console.error("비밀번호 재설정 메일 실패:", error.message);
  // 너무 자주 보내면 Supabase 가 막는다: 그때만 알려 준다
  if (error && /rate|seconds/i.test(error.message)) redirect("/forgot?error=" + encodeURIComponent("잠시 후 다시 시도해 주세요."));
  redirect("/forgot?sent=1");
}

/** 메일 링크로 들어온 뒤 새 비밀번호를 정한다 (/auth/confirm 이 세션을 만들어 둔다) */
export async function resetPassword(formData: FormData) {
  const password = String(formData.get("password") ?? "");
  const back = (msg: string) => redirect("/reset?error=" + encodeURIComponent(msg));
  if (password.length < 8) back("비밀번호는 8자 이상으로 적어 주세요.");
  const confirm = formData.get("password2");
  if (confirm !== null && password !== String(confirm)) back("비밀번호 확인이 같지 않아요.");
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    console.error("비밀번호 변경 실패:", error.message);
    back(/session|auth/i.test(error.message) ? "링크가 만료됐어요. 비밀번호 찾기를 다시 해 주세요." : /same|different/i.test(error.message) ? "이전과 다른 비밀번호로 적어 주세요." : "바꾸지 못했어요. 잠시 후 다시 시도해 주세요.");
  }
  redirect("/projects");
}

/** 아이디(이메일) 찾기: 가입 이름으로 가려진 이메일을 찾는다 (supabase/migrations/0011_find_login.sql) */
export async function findLoginId(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  if (name.length < 2) redirect("/find-id?error=" + encodeURIComponent("가입할 때 적은 이름을 2자 이상 적어 주세요."));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("find_login_emails", { p_name: name });
  if (error) {
    console.error("아이디 찾기 실패:", error.message);
    redirect("/find-id?error=" + encodeURIComponent("찾지 못했어요. 잠시 후 다시 시도해 주세요."));
  }
  const found = (data as { email: string }[]).map((r) => r.email);
  redirect("/find-id?" + new URLSearchParams({ name, found: found.join(",") || "-" }).toString());
}

/**
 * 메일 링크가 돌아올 우리 사이트 주소.
 *   NEXT_PUBLIC_SITE_URL(배포 환경 변수, 예: https://record-roan.vercel.app) → 요청의 origin → 프록시가 붙인 host 순서.
 * 이 주소가 Supabase Redirect URLs 에 없으면 Supabase 는 Site URL 로 보낸다 (그게 localhost 면 메일 링크가 localhost 가 된다).
 */
async function siteUrl(): Promise<string> {
  const fixed = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
  if (fixed) return fixed;
  const h = await headers();
  const origin = h.get("origin");
  if (origin) return origin;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  return host ? `${h.get("x-forwarded-proto") ?? "https"}://${host}` : "";
}
