-- 0015 키워드 정리 안전장치 (판단기록 D057·D059, 팀원 제안 A)
--   1) keyword_runs 에 실행 상태(success/partial/failed)·단계·임베딩 모델 칸
--   2) 학생별 문맥 판정 캐시 keyword_context_decisions (원문 대신 SHA-256 문맥 키만)
--   3) 실행별 잠금 토큰(kw_take_lock/kw_finish_lock): 90초 넘게 걸린 옛 실행이 새 실행의 잠금·결과를 덮지 못하게
--   4) kw_commit_project: 분석한 스냅샷이 그대로일 때만 AI 태그 교체 + 사전 학습 + 성공 기록을 한 트랜잭션으로
--   5) kw_commit_graph / kw_log_failure / kw_touch_if_owner: 같은 토큰을 가진 실행만
-- 코드(lib/server/keywords/refresh.ts)는 이 마이그레이션이 없으면 예전 방식으로, 있으면 자동으로 이 함수들을 쓴다.

-- 한 번에 적용한다: 중간에 실패하면 아무것도 바뀌지 않는다
begin;

-- 예전 실행 행은 상태 칸이 없었다 (D034 원문: previous runs predate status and are successful only insofar as their saved fingerprint was accepted.)
alter table public.keyword_runs
  add column status text not null default 'success' check (status in ('success', 'partial', 'failed')),
  add column stage text,
  add column embedding_model text,
  add column embedding_dimensions integer;
update public.keyword_runs set status = 'failed', stage = 'judge'
where exists (select 1 from unnest(problems) p where p like 'AI 검증 실패:%');

-- D057 이 상태 칸 없이 남긴 실패 행: 지문 앞 'fail:' 을 떼고 실패로 표시한다 (D059)
update public.keyword_runs
set status = 'failed', stage = coalesce(stats->>'stage', 'refresh'), fingerprint = substr(fingerprint, 6)
where fingerprint like 'fail:%';

-- Context keys are SHA-256 hashes of the candidate, local evidence, title/topic and judge version/model.
-- Raw student text is never stored here. Global aliases remain available for unambiguous words.
create table public.keyword_context_decisions (
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  context_key text not null check (context_key ~ '^[0-9a-f]{64}$'),
  surface text not null,
  decision text not null check (decision in ('keyword', 'stop')),
  keyword_id bigint references public.keywords on delete set null,
  created_at timestamptz not null default now(),
  primary key (owner_id, context_key)
);
alter table public.keyword_context_decisions enable row level security;
create policy own on public.keyword_context_decisions for select to authenticated using (owner_id = (select auth.uid()));
grant select on public.keyword_context_decisions to authenticated;

create or replace function public.kw_learn_context(p_items jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 300 then
    raise exception 'invalid context decisions';
  end if;
  insert into public.keyword_context_decisions (owner_id, context_key, surface, decision, keyword_id)
  select auth.uid(), i->>'key', i->>'surface', i->>'decision',
    (select k.id from public.keywords k where lower(k.canonical) = lower(i->>'canonical'))
  from jsonb_array_elements(p_items) i
  where i->>'decision' in ('keyword', 'stop') and (i->>'key') ~ '^[0-9a-f]{64}$'
  on conflict (owner_id, context_key) do nothing;
end $$;
revoke all on function public.kw_learn_context(jsonb) from public, anon;
grant execute on function public.kw_learn_context(jsonb) to authenticated;

-- Atomic claim for the existing 90-second per-student background lock.
create or replace function public.kw_take_lock()
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_state jsonb;
  v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_at bigint;
  v_token uuid := gen_random_uuid();
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  select coalesce(ui_state, '{}'::jsonb) into v_state
  from public.profiles where id = auth.uid() for update;
  if not found then return null; end if;
  v_at := case when (v_state->>'kw_lock') ~ '^[0-9]+$' then (v_state->>'kw_lock')::bigint else 0 end;
  if v_now - v_at < 90000 then return null; end if;
  update public.profiles set ui_state = jsonb_set(jsonb_set(v_state, '{kw_lock}', to_jsonb(v_now)),
    '{kw_lock_token}', to_jsonb(v_token::text)) where id = auth.uid();
  return v_token;
end $$;
revoke all on function public.kw_take_lock() from public, anon;
grant execute on function public.kw_take_lock() to authenticated;

-- A timed-out worker cannot release or extend the lock of its successor.
create or replace function public.kw_finish_lock(p_token uuid, p_hold_ms integer default 0)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_state jsonb;
  v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if p_hold_ms < 0 or p_hold_ms > 900000 then raise exception 'invalid hold'; end if;
  select coalesce(ui_state, '{}'::jsonb) into v_state from public.profiles where id = auth.uid() for update;
  if not found or v_state->>'kw_lock_token' is distinct from p_token::text then return false; end if;
  v_state := v_state - 'kw_lock_token' - 'kw_lock';
  if p_hold_ms > 0 then
    v_state := jsonb_set(v_state, '{kw_lock}', to_jsonb(v_now + p_hold_ms - 90000));
  end if;
  update public.profiles set ui_state = v_state where id = auth.uid();
  return true;
end $$;
revoke all on function public.kw_finish_lock(uuid, integer) from public, anon;
grant execute on function public.kw_finish_lock(uuid, integer) to authenticated;

-- Atomically replace current AI tags and record success, only if the project still matches
-- the snapshot that was analyzed. The caller uses the student's authenticated session.
create or replace function public.kw_commit_project(
  p_project_id uuid, p_fingerprint text, p_expected jsonb, p_rows jsonb, p_run jsonb, p_learn jsonb,
  p_lock_token uuid
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_project public.projects%rowtype;
  v_current jsonb;
  v_learned jsonb;
  v_state jsonb;
  v_last_success text;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  select coalesce(ui_state, '{}'::jsonb) into v_state from public.profiles where id = auth.uid() for update;
  if not found or v_state->>'kw_lock_token' is distinct from p_lock_token::text then
    raise exception 'stale keyword lock';
  end if;
  select * into v_project from public.projects
    where id = p_project_id and owner_id = auth.uid() for update;
  if not found then raise exception 'project not found'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 1000 then
    raise exception 'invalid keyword rows';
  end if;

  -- Lock existing records so an edit cannot race the final snapshot check.
  perform 1 from public.records where project_id = p_project_id and owner_id = auth.uid() for update;
  select jsonb_build_object(
    'title', v_project.title, 'topic', v_project.topic,
    'records', coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'title', r.title, 'version_id', rv.id
    ) order by r.id) filter (where r.id is not null), '[]'::jsonb)
  ) into v_current
  from public.records r
  left join public.record_versions rv on rv.record_id = r.id and rv.version = r.current_version
  where r.project_id = p_project_id and r.owner_id = auth.uid();
  if v_current is distinct from p_expected then raise exception 'stale keyword snapshot'; end if;
  select fingerprint into v_last_success from public.keyword_runs
    where project_id = p_project_id and owner_id = auth.uid() and status = 'success'
    order by created_at desc, id desc limit 1;
  if v_last_success = p_fingerprint then return null; end if;
  if exists (
    select 1 from jsonb_array_elements(p_rows) e
    where not exists (
      select 1 from jsonb_array_elements(v_current->'records') r
      where r->>'version_id' = e->>'record_version_id'
    )
  ) then raise exception 'keyword row outside current project'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('canonical', k.canonical, 'id', k.id)), '[]'::jsonb)
    into v_learned
  from public.kw_learn(
    coalesce(p_learn->'created', '[]'::jsonb),
    coalesce(p_learn->'aliases', '[]'::jsonb),
    coalesce(p_learn->'axes_for', '[]'::jsonb)
  ) k;
  perform public.kw_learn_context(coalesce(p_learn->'contexts', '[]'::jsonb));

  delete from public.experiences e
  where e.project_id = p_project_id and e.owner_id = auth.uid() and e.source = 'ai'
    and e.record_version_id in (
      select (r->>'version_id')::uuid from jsonb_array_elements(v_current->'records') r
      where r->>'version_id' is not null
    );
  insert into public.experiences (project_id, record_version_id, tags, source, rule_version)
  select p_project_id, (e->>'record_version_id')::uuid, e->'tags', 'ai', p_run->>'pipeline_version'
  from jsonb_array_elements(p_rows) e;

  insert into public.keyword_runs (
    project_id, fingerprint, pipeline_version, params, stats, model,
    input_tokens, output_tokens, problems, status, stage, embedding_model, embedding_dimensions
  ) values (
    p_project_id, p_fingerprint, p_run->>'pipeline_version', p_run->'params', p_run->'stats', p_run->>'model',
    nullif(p_run->>'input_tokens', '')::integer, nullif(p_run->>'output_tokens', '')::integer,
    coalesce(array(select jsonb_array_elements_text(p_run->'problems')), '{}'),
    'success', 'commit', p_run->>'embedding_model', nullif(p_run->>'embedding_dimensions', '')::integer
  );
  return v_learned;
end $$;

revoke all on function public.kw_commit_project(uuid, text, jsonb, jsonb, jsonb, jsonb, uuid) from public, anon;
grant execute on function public.kw_commit_project(uuid, text, jsonb, jsonb, jsonb, jsonb, uuid) to authenticated;

-- The graph calculated by an expired worker must not become the latest analysis_run.
create or replace function public.kw_commit_graph(
  p_lock_token uuid, p_expected jsonb, p_relations jsonb, p_threshold numeric, p_rule_version text
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_state jsonb;
  v_current jsonb;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  select coalesce(ui_state, '{}'::jsonb) into v_state from public.profiles where id = auth.uid() for update;
  if not found or v_state->>'kw_lock_token' is distinct from p_lock_token::text then
    raise exception 'stale keyword lock';
  end if;
  perform 1 from public.projects where owner_id = auth.uid() for update;
  perform 1 from public.records where owner_id = auth.uid() for update;
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'version_id', rv.id) order by r.id), '[]'::jsonb)
    into v_current from public.records r
    left join public.record_versions rv on rv.record_id = r.id and rv.version = r.current_version
    where r.owner_id = auth.uid();
  if v_current is distinct from p_expected then raise exception 'stale graph snapshot'; end if;
  insert into public.analysis_runs (purpose, input_refs, rule_version, threshold, relations)
  values ('graph', array(select (e->>'version_id')::uuid from jsonb_array_elements(p_expected) e
    where e->>'version_id' is not null), p_rule_version, p_threshold, p_relations);
end $$;
revoke all on function public.kw_commit_graph(uuid, jsonb, jsonb, numeric, text) from public, anon;
grant execute on function public.kw_commit_graph(uuid, jsonb, jsonb, numeric, text) to authenticated;

-- Failure logging and keyword usage updates are also fenced: an expired worker
-- must not change the status shown for a newer run or touch its counters.
create or replace function public.kw_log_failure(p_lock_token uuid, p_run jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_state jsonb;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  select coalesce(ui_state, '{}'::jsonb) into v_state from public.profiles where id = auth.uid() for update;
  if not found or v_state->>'kw_lock_token' is distinct from p_lock_token::text then return false; end if;
  if p_run->>'status' not in ('failed', 'partial') then raise exception 'invalid failure status'; end if;
  if not exists (select 1 from public.projects where id = (p_run->>'project_id')::uuid and owner_id = auth.uid()) then
    raise exception 'project not found';
  end if;
  insert into public.keyword_runs (project_id, fingerprint, pipeline_version, params, stats,
    status, stage, embedding_model, embedding_dimensions, problems)
  values ((p_run->>'project_id')::uuid, p_run->>'fingerprint', p_run->>'pipeline_version',
    p_run->'params', p_run->'stats', p_run->>'status', p_run->>'stage',
    p_run->>'embedding_model', nullif(p_run->>'embedding_dimensions', '')::integer,
    coalesce(array(select jsonb_array_elements_text(p_run->'problems')), '{}'));
  return true;
end $$;
revoke all on function public.kw_log_failure(uuid, jsonb) from public, anon;
grant execute on function public.kw_log_failure(uuid, jsonb) to authenticated;

create or replace function public.kw_touch_if_owner(p_lock_token uuid, p_ids bigint[])
returns boolean language plpgsql security definer set search_path = public as $$
declare v_state jsonb;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  select coalesce(ui_state, '{}'::jsonb) into v_state from public.profiles where id = auth.uid() for update;
  if not found or v_state->>'kw_lock_token' is distinct from p_lock_token::text then return false; end if;
  perform public.kw_touch(p_ids);
  return true;
end $$;
revoke all on function public.kw_touch_if_owner(uuid, bigint[]) from public, anon;
grant execute on function public.kw_touch_if_owner(uuid, bigint[]) to authenticated;

commit;
