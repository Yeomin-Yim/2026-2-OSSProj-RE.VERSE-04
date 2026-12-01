-- 회원 탈퇴 (D125, 임시 · 시연용 테스트 계정 정리)
-- 로그인한 본인 계정만 지운다. 프로젝트·기록·포트폴리오 등은 owner_id 의 on delete cascade 로 함께 지워진다.
-- 관리자 키 없이 쓰려고 security definer 함수로 만들고, 로그인한 사용자(authenticated)에게만 실행 권한을 준다.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  delete from auth.users where id = me;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
