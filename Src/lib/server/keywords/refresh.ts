// 기록이 바뀐 프로젝트만 키워드 파이프라인을 다시 돌리고, 결과를 기록 태그(experiences, source=ai)로 저장한다.
// 저장 응답을 보낸 뒤(after) 실행된다. 실패해도 기록 저장에는 영향이 없고, 규칙 태그로 계속 동작한다.

import { isSubjectProject, matchingMode, PARAMS, PIPELINE_VERSION, isKeywordCode, keywordFingerprint, needsKeywordRefresh, projectSnapshot, type Tag } from "@/lib/core/index.ts";
import { loadDictionary } from "../dictionary";
import { loadAxisVectors, ruleAxisHints } from "./axes";
import type { Db } from "../auth";
import { recomputeGraph } from "../graph";
import { EMBED_DIMENSIONS, EMBED_MODEL, MODEL, embedTexts } from "../openai";
import { listProjects, listRecords, type RecordView } from "../projects";
import { JUDGE_VERSION, judgeWithOpenAI } from "./judge";
import { runKeywordPipeline, type Deps } from "./pipeline";
import { compact, supabaseKeywordStore, touchKeywords } from "./store";

/** 한 번에 다시 계산할 최대 프로젝트 수 (나머지는 다음 저장 때). 서버 함수 시간 제한 대비 */
const MAX_PROJECTS_PER_RUN = 4;

// ───── 마이그레이션 0015(안전장치) 감지 (D059)
//   있으면: 실행별 잠금 토큰 · 한 번에 저장(kw_commit_project) · 문맥 판정 캐시 · 실패 상태 칸
//   없으면: D057 방식(ui_state 시각 잠금 · 'fail:' 지문 · 저장 직전 버전 확인 · 문맥 재판정 끔)
//   배포와 SQL 적용 순서가 엇갈려도 깨지지 않게, 없다고 나오면 5분 뒤에 다시 확인한다
let safety: { ok: boolean; at: number } = { ok: false, at: 0 };
export async function hasKeywordSafety(db: Db): Promise<boolean> {
  if (safety.ok || Date.now() - safety.at < 5 * 60_000) return safety.ok;
  const { error } = await db.from("keyword_context_decisions").select("context_key").limit(1);
  safety = { ok: !error, at: Date.now() };
  return safety.ok;
}

export async function keywordDeps(db: Db, safe = false): Promise<Deps> {
  const { dict } = await loadDictionary(db);
  return {
    axisHints: ruleAxisHints(dict),
    store: supabaseKeywordStore(db, { contextCache: safe }),
    embed: embedTexts,
    judge: judgeWithOpenAI,
    modelId: MODEL,
    axes: async () => loadAxisVectors(dict, embedTexts),
  };
}

/** 프로젝트 지문: 제목·주제·기록(ID·제목·버전)·문장 + 파이프라인·판정·모델·사전 버전. 하나라도 바뀌면 다시 돈다 (D057) */
export function fingerprint(project: { title: string; topic: string | null }, records: RecordView[], dictionaryVersion = ""): string {
  return keywordFingerprint(project, records, [PIPELINE_VERSION, JUDGE_VERSION, MODEL, EMBED_MODEL, String(EMBED_DIMENSIONS), dictionaryVersion]);
}

/** 실패한 실행은 keyword_runs 에 이 접두어를 붙인 지문으로 남긴다 (상태 칸이 생기기 전의 방식, D057) */
const FAIL = "fail:";
/** 같은 지문으로 자동 재시도하는 최대 횟수 */
const MAX_FAILS = 3;

const keywordsOn = () => !!process.env.OPENAI_API_KEY && matchingMode(process.env.RECORD_MATCHING) !== "rules";

/** 기록이 바뀌었는데 키워드를 아직 다시 정리하지 않은 프로젝트들 */
/** keyword_runs 를 최신순으로: 0015 가 있으면 status 칸, 없으면 'fail:' 지문으로 성공·실패를 가린다 */
async function recentRuns(db: Db, limit: number): Promise<{ project_id: string | null; print: string; ok: boolean }[]> {
  const safe = await hasKeywordSafety(db);
  const { data, error } = safe
    ? await db.from("keyword_runs").select("project_id, fingerprint, status").order("created_at", { ascending: false }).order("id", { ascending: false }).limit(limit)
    : await db.from("keyword_runs").select("project_id, fingerprint").order("created_at", { ascending: false }).limit(limit);
  if (error) throw new Error(error.message);
  return (data as { project_id: string | null; fingerprint: string; status?: string }[]).map((r) => {
    const legacyFail = r.fingerprint.startsWith(FAIL);
    return { project_id: r.project_id, print: legacyFail ? r.fingerprint.slice(FAIL.length) : r.fingerprint, ok: safe ? r.status === "success" && !legacyFail : !legacyFail };
  });
}

async function pendingProjects(db: Db, projects?: Awaited<ReturnType<typeof listProjects>>, records?: RecordView[]) {
  const [ps, rs, runs, dictionary] = await Promise.all([
    projects ?? listProjects(db),
    records ?? listRecords(db),
    recentRuns(db, 1000),
    loadDictionary(db),
  ]);
  // 프로젝트마다: 가장 최근 성공 지문, 그 뒤로 쌓인 실패(지문별 횟수). 예전 성공(A→B→A 의 첫 A)은 보지 않는다
  const lastPrint = new Map<string, string>();
  const failures = new Map<string, number>();
  for (const r of runs) {
    if (!r.project_id || lastPrint.has(r.project_id)) continue;
    if (!r.ok) {
      const key = `${r.project_id}:${r.print}`;
      failures.set(key, (failures.get(key) ?? 0) + 1);
    } else lastPrint.set(r.project_id, r.print);
  }
  return ps
    .map((p) => ({ project: p, records: rs.filter((r) => r.project_id === p.id) }))
    .map((x) => ({ ...x, print: fingerprint(x.project, x.records, dictionary.dict.version) }))
    // 기록이 하나도 없어도 예전에 정리한 적이 있으면 한 번 더 돌려 남은 키워드를 지운다
    .filter((x) => needsKeywordRefresh(x.records.length, x.print, lastPrint.get(x.project.id)) && (failures.get(`${x.project.id}:${x.print}`) ?? 0) < MAX_FAILS)
    // 추천에 쓰이는 팀·개인주제 프로젝트를 먼저 정리한다. 과목·일반 활동은 뒤로 (거캠으로 10개 넘게 들어올 때 추천이 늦게 채워지던 문제, 판단기록 D26)
    .sort((a, b) => Number(isSubjectProject(a.project.title)) - Number(isSubjectProject(b.project.title)));
}

/** 연결 그래프에서 "N개 프로젝트 정리 중" 안내에 쓴다. 이미 읽어 둔 프로젝트·기록을 넘기면 다시 읽지 않는다 */
export async function keywordBacklog(db: Db, projects?: Awaited<ReturnType<typeof listProjects>>, records?: RecordView[]): Promise<number> {
  if (!keywordsOn()) return 0;
  return (await pendingProjects(db, projects, records).catch(() => [])).length;
}

/** 가장 최근 실행이 실패로 끝난 프로젝트 수 (그래프 화면 안내용) */
export async function keywordFailureCount(db: Db): Promise<number> {
  const runs = await recentRuns(db, 500).catch(() => []);
  const latest = new Map<string, boolean>();
  for (const r of runs) if (r.project_id && !latest.has(r.project_id)) latest.set(r.project_id, r.ok);
  return [...latest.values()].filter((ok) => !ok).length;
}

/** lockToken: 0015 의 실행 토큰. 있으면 한 번에 저장(kw_commit_project) 경로, 없으면 D057 경로 */
export async function refreshKeywords(db: Db, lockToken: string | null = null): Promise<{ processed: number; skipped: number }> {
  if (!keywordsOn()) return { processed: 0, skipped: 0 };
  const changed = await pendingProjects(db);

  const deps = await keywordDeps(db, !!lockToken);
  let firstError: unknown = null;
  for (const x of changed.slice(0, MAX_PROJECTS_PER_RUN)) {
    try {
      if (lockToken) await refreshProjectSafe(db, deps, x.project, x.records, x.print, lockToken);
      else await refreshProject(db, deps, x.project, x.records, x.print);
    } catch (e) {
      // 결과를 버리고 직전 태그를 그대로 둔다. 같은 지문은 MAX_FAILS 번까지만 다시 시도 (D057)
      const message = e instanceof Error ? e.message : String(e);
      const stage = /AI 판정|AI 검증/.test(message) ? "judge" : /임베딩/.test(message) ? "embedding" : "refresh";
      if (/stale keyword snapshot/.test(message)) { console.info(`키워드 정리 (${x.project.title}): 도중에 기록이 바뀌어 저장하지 않음`); continue; }
      // 정리하는 사이에 프로젝트가 지워지거나 합쳐졌다: 실패가 아니다. 실패로 치면 15분 보류가 걸려 다른 프로젝트까지 멈춘다 (D105)
      if (/project not found/.test(message)) { console.info(`키워드 정리 (${x.project.title}): 도중에 프로젝트가 지워지거나 합쳐져 건너뜀`); continue; }
      const { error } = lockToken ? await db.rpc("kw_log_failure", { p_lock_token: lockToken, p_run: {
        project_id: x.project.id, fingerprint: x.print, pipeline_version: `${PIPELINE_VERSION}/${JUDGE_VERSION}`,
        params: PARAMS, stats: {}, status: "failed", stage, embedding_model: EMBED_MODEL, embedding_dimensions: EMBED_DIMENSIONS,
        problems: [message.slice(0, 300)],
      } }) : await db.from("keyword_runs").insert({
        project_id: x.project.id,
        fingerprint: FAIL + x.print,
        pipeline_version: `${PIPELINE_VERSION}/${JUDGE_VERSION}`,
        params: PARAMS,
        stats: { failed: true, stage },
        problems: [message.slice(0, 300)],
      });
      if (error) console.error("키워드 실패 기록 저장 실패:", error.message);
      firstError ??= e;
    }
  }
  if (firstError) throw firstError;
  return { processed: Math.min(changed.length, MAX_PROJECTS_PER_RUN), skipped: Math.max(0, changed.length - MAX_PROJECTS_PER_RUN) };
}

/** 0015 경로: 학습할 사전 항목을 모아 두었다가, 스냅샷 확인·AI 태그 교체·학습·성공 기록을 DB 한 트랜잭션으로 (D059) */
async function refreshProjectSafe(
  db: Db,
  deps: Deps,
  project: { id: string; title: string; topic: string | null },
  records: RecordView[],
  print: string,
  lockToken: string,
) {
  const before = new Set(records.flatMap((r) => r.tags).filter((t) => isKeywordCode(t.code)).map((t) => t.code));
  type Learn = Parameters<Deps["store"]["learn"]>;
  let pending: { created: Learn[0]; aliases: Learn[1]; axes_for: NonNullable<Learn[2]>; contexts: NonNullable<Learn[3]> } = { created: [], aliases: [], axes_for: [], contexts: [] };
  const staged: Deps = { ...deps, store: { ...deps.store, async learn(created, aliases, axesFor = [], contexts = []) {
    pending = { created, aliases, axes_for: axesFor, contexts };
    return new Map();
  } } };
  const result = await runKeywordPipeline(
    { mode: "student", title: project.title, topic: project.topic,
      recordTitles: records.map((r) => ({ title: r.title, sids: r.sentences.map((s) => s.sid) })),
      sentences: records.flatMap((r) => r.sentences) },
    staged,
  );

  const bySid = new Map<string, string>();
  for (const r of records) if (r.version_id) for (const s of r.sentences) bySid.set(s.sid, r.version_id);
  const perVersion = new Map<string, Tag[]>();
  for (const t of result.tags) {
    const v = bySid.get(t.sid);
    if (v) perVersion.set(v, [...(perVersion.get(v) ?? []), t]);
  }
  const { data: learned, error } = await db.rpc("kw_commit_project", {
    p_project_id: project.id, p_fingerprint: print, p_expected: projectSnapshot(project, records), p_lock_token: lockToken,
    p_rows: [...perVersion].map(([record_version_id, tags]) => ({ record_version_id, tags })),
    p_learn: { ...pending, created: pending.created.map((k) => ({ canonical: k.canonical, category: k.category, embedding: compact(k.vector), origin: k.origin, axes: k.axes })) },
    p_run: { pipeline_version: `${PIPELINE_VERSION}/${JUDGE_VERSION}`, params: PARAMS, stats: result.stats,
      model: result.usage?.model ?? null, input_tokens: result.usage?.input_tokens ?? null, output_tokens: result.usage?.output_tokens ?? null,
      problems: result.problems.slice(0, 50), embedding_model: EMBED_MODEL, embedding_dimensions: EMBED_DIMENSIONS },
  });
  if (error) throw new Error(error.message.includes("stale keyword snapshot") ? "stale keyword snapshot" : "키워드 결과 저장 실패: " + error.message);
  if (learned == null) return; // 같은 지문을 다른 실행이 먼저 확정했다
  const ids = new Map(((learned ?? []) as { canonical: string; id: number }[]).map((r) => [r.canonical, r.id]));
  const newIds = result.keywords.filter((k) => !before.has(k.code)).map((k) => k.keyword_id ?? ids.get(k.canonical)).filter((id): id is number => id != null);
  if (newIds.length) {
    const { error: touchError } = await db.rpc("kw_touch_if_owner", { p_lock_token: lockToken, p_ids: newIds });
    if (touchError) console.error("키워드 사용 수 갱신 실패:", touchError.message);
  }
  if (result.problems.length) console.warn(`키워드 정리 바로잡음 (${project.title}):`, result.problems);
  console.info(`키워드 정리 (${project.title}):`, result.stats, result.usage);
}

/** D057 경로 (0015 없을 때) */
async function refreshProject(
  db: Db,
  deps: Deps,
  project: { id: string; title: string; topic: string | null },
  records: RecordView[],
  print: string,
) {
  const before = new Set(records.flatMap((r) => r.tags).filter((t) => isKeywordCode(t.code)).map((t) => t.code));
  const result = await runKeywordPipeline(
    { mode: "student", title: project.title, topic: project.topic,
      recordTitles: records.map((r) => ({ title: r.title, sids: r.sentences.map((s) => s.sid) })),
      sentences: records.flatMap((r) => r.sentences) },
    deps,
  );

  // 분석하는 동안 학생이 기록을 고쳤으면 이 결과는 낡았다: 쓰지 않고 다음 실행에 맡긴다 (원자 커밋 대신, D057)
  const now = await listRecords(db, project.id);
  const snap = (rs: RecordView[]) => rs.map((r) => `${r.id}:${r.version_id}`).sort().join("|");
  if (snap(now) !== snap(records)) {
    console.info(`키워드 정리 (${project.title}): 도중에 기록이 바뀌어 저장하지 않음`);
    return;
  }

  // 기록(현재 버전)마다 그 기록 문장에 붙은 키워드만 저장한다
  const versions = records.filter((r) => r.version_id);
  const bySid = new Map<string, string>();
  for (const r of versions) for (const s of r.sentences) bySid.set(s.sid, r.version_id!);
  const perVersion = new Map<string, Tag[]>();
  for (const t of result.tags) {
    const v = bySid.get(t.sid);
    if (v) perVersion.set(v, [...(perVersion.get(v) ?? []), t]);
  }

  const versionIds = versions.map((r) => r.version_id!);
  if (versionIds.length) {
    const del = await db.from("experiences").delete().in("record_version_id", versionIds).eq("source", "ai");
    if (del.error) throw new Error(del.error.message);
  }
  if (perVersion.size) {
    const ins = await db.from("experiences").insert(
      [...perVersion].map(([record_version_id, tags]) => ({
        project_id: project.id,
        record_version_id,
        tags,
        source: "ai",
        rule_version: PIPELINE_VERSION,
      })),
    );
    if (ins.error) throw new Error(ins.error.message);
  }

  // 이 프로젝트에 처음 붙은 키워드만 사용 수를 올린다 (같은 프로젝트를 다시 돌려도 두 번 세지 않게)
  await touchKeywords(db, result.keywords.filter((k) => !before.has(k.code) && k.keyword_id != null).map((k) => k.keyword_id!));

  const run = await db.from("keyword_runs").insert({
    project_id: project.id,
    fingerprint: print,
    pipeline_version: `${PIPELINE_VERSION}/${JUDGE_VERSION}`,
    params: PARAMS,
    stats: result.stats,
    model: result.usage?.model ?? null,
    input_tokens: result.usage?.input_tokens ?? null,
    output_tokens: result.usage?.output_tokens ?? null,
    problems: result.problems.slice(0, 50),
  });
  if (run.error) throw new Error(run.error.message);
  if (result.problems.length) console.warn(`키워드 정리 바로잡음 (${project.title}):`, result.problems);
  console.info(`키워드 정리 (${project.title}):`, result.stats, result.usage);
}

/** 기록이 바뀐 뒤 부르는 것: 키워드 갱신 → 연결선 재계산. 키워드가 실패해도 연결선은 다시 계산한다 */
export async function afterRecordsChanged(db: Db, userId?: string) {
  // 같은 학생의 정리가 이미 돌고 있으면 건너뛴다 (AI 를 같은 프로젝트에 두 번 부르지 않게)
  //   같은 서버 안: running · 서버가 여러 대(서버리스): profiles.ui_state.kw_lock 시각 (90초 지나면 풀린 것으로 본다)
  if (userId && running.has(userId)) return;
  if (await hasKeywordSafety(db)) return afterRecordsChangedSafe(db, userId);
  if (userId && !(await takeLock(db, userId))) return;
  if (userId) running.add(userId);
  let failed = false;
  try {
    await refreshKeywords(db).catch((e) => { failed = true; console.error("키워드 갱신 실패:", e); });
    await recomputeGraph(db).catch((e) => console.error("연결선 재계산 실패:", e));
  } finally {
    if (userId) {
      running.delete(userId);
      // 실패(크레딧 소진·장애)하면 15분 동안 다시 부르지 않는다: 자동 새로고침마다 AI 를 다시 부르지 않게 (D40)
      if (failed) await holdLock(db, userId, FAIL_HOLD_MS).catch(() => {});
      else await releaseLock(db, userId).catch(() => {});
    }
  }
}
const running = new Set<string>();
const LOCK_MS = 90_000;
const FAIL_HOLD_MS = 15 * 60_000;

/** 잠금 시각을 미래로 두어 holdMs 동안 takeLock 이 실패하게 한다 */
async function holdLock(db: Db, userId: string, holdMs: number) {
  const { data } = await db.from("profiles").select("ui_state").eq("id", userId).maybeSingle();
  const state = (data?.ui_state ?? {}) as Record<string, unknown>;
  await db.from("profiles").update({ ui_state: { ...state, kw_lock: Date.now() + holdMs - LOCK_MS } }).eq("id", userId);
}

async function takeLock(db: Db, userId: string): Promise<boolean> {
  const { data } = await db.from("profiles").select("ui_state").eq("id", userId).maybeSingle();
  const state = (data?.ui_state ?? {}) as Record<string, unknown>;
  const at = typeof state.kw_lock === "number" ? state.kw_lock : 0;
  if (Date.now() - at < LOCK_MS) return false;
  const { error } = await db.from("profiles").update({ ui_state: { ...state, kw_lock: Date.now() } }).eq("id", userId);
  return !error;
}

async function releaseLock(db: Db, userId: string) {
  const { data } = await db.from("profiles").select("ui_state").eq("id", userId).maybeSingle();
  const { kw_lock: _, ...rest } = (data?.ui_state ?? {}) as Record<string, unknown>;
  await db.from("profiles").update({ ui_state: rest }).eq("id", userId);
}

/** 0015 경로: 실행별 토큰으로 잠그고, 연결선도 같은 토큰으로만 저장한다. 실패면 15분 보류 (D059) */
async function afterRecordsChangedSafe(db: Db, userId?: string) {
  const { data: token, error } = await db.rpc("kw_take_lock");
  if (error) { console.error("키워드 잠금 실패:", error.message); return; }
  if (typeof token !== "string") return; // 다른 실행이 돌고 있다
  if (userId) running.add(userId);
  let failed = false;
  try {
    await refreshKeywords(db, token).catch((e) => { failed = true; console.error("키워드 갱신 실패:", e); });
    await recomputeGraph(db, token).catch((e) => console.error("연결선 재계산 실패:", e));
  } finally {
    if (userId) running.delete(userId);
    const { error: finishError } = await db.rpc("kw_finish_lock", { p_token: token, p_hold_ms: failed ? FAIL_HOLD_MS : 0 });
    if (finishError) console.error("키워드 잠금 해제 실패:", finishError.message);
  }
}
