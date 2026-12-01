// 개발용: 포트폴리오 초안 지금 방식(classic) vs STAR 두 단계(star) 나란히 비교 (D111). 배포에서는 열리지 않는다.
//   /portfolio/compare            → 지금 포트폴리오에 담긴 프로젝트(최대 3개)
//   /portfolio/compare?pid=<id>   → 그 프로젝트 하나
// 저장하지 않는다. 들어올 때마다 AI 를 부른다(프로젝트당 3번).
import { notFound } from "next/navigation";
import { DRAFT_SECTIONS, type DraftKey } from "@/lib/core/index.ts";
import { requireUser } from "@/lib/server/auth";
import { listProjects } from "@/lib/server/projects";
import { getPortfolio } from "@/lib/server/student/portfolio";
import { generateDraft } from "@/lib/server/student/portfolio-draft";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Search = Record<string, string | string[] | undefined>;

export default async function ComparePage({ searchParams }: { searchParams: Promise<Search> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const sp = await searchParams;
  const { supabase } = await requireUser();
  const [projects, portfolio] = await Promise.all([listProjects(supabase), getPortfolio(supabase)]);
  const pid = typeof sp.pid === "string" ? sp.pid : null;
  const ids = (pid ? [pid] : portfolio.project_ids).filter((id) => projects.some((p) => p.id === id)).slice(0, 3);
  const runs = await Promise.all(ids.map(async (id) => {
    const [classic, star] = await Promise.all([
      generateDraft(supabase, id, "classic").catch((e) => ({ error: String(e?.message ?? e) })),
      generateDraft(supabase, id, "star").catch((e) => ({ error: String(e?.message ?? e) })),
    ]);
    return { id, title: projects.find((p) => p.id === id)!.title, classic, star };
  }));
  const text = (r: unknown, k: DraftKey) => {
    if (!r || typeof r !== "object" || "error" in r) return "";
    const f = (r as { fields: { simple: Record<string, { text: string }>; detailed: Record<string, { text: string }> } }).fields;
    return (k.startsWith("d_") ? f.detailed[k] : f.simple[k])?.text ?? "";
  };
  const meta = (r: unknown) => (r && typeof r === "object" && "error" in r ? `실패: ${(r as { error: string }).error}` : `${Math.round((r as { ms: number }).ms / 1000)}초 · 바로잡음 ${(r as { problems: string[] }).problems.length}건`);
  return (
    <div className="page cmp">
      <h1 className="title">포트폴리오 초안 비교 <small>개발용 · 저장 안 함</small></h1>
      <p className="subtitle">왼쪽 = 지금 방식(한 번에 16칸) · 오른쪽 = STAR 두 단계(사실 뽑기 → 쓰기). 같은 기록·같은 근거 검증.</p>
      {!runs.length && <p>비교할 프로젝트가 없어요. 포트폴리오에 프로젝트를 담거나 ?pid= 를 붙여 주세요.</p>}
      {runs.map((r) => (
        <section key={r.id} className="cmp-proj">
          <h2>{r.title}</h2>
          <div className="cmp-row cmp-head"><span>칸</span><span>지금 방식 · {meta(r.classic)}</span><span>STAR · {meta(r.star)}</span></div>
          {DRAFT_SECTIONS.map((s) => (
            <div key={s.key} className={"cmp-row" + (s.key === "d_problem" ? " cmp-split" : "")}>
              <span><b>{s.label}</b><small>{s.key.startsWith("d_") ? "상세형" : "간단형"} · {s.target}자</small></span>
              <p>{text(r.classic, s.key) || <em>비어 있음</em>}<small>{text(r.classic, s.key).length}자</small></p>
              <p>{text(r.star, s.key) || <em>비어 있음</em>}<small>{text(r.star, s.key).length}자</small></p>
            </div>
          ))}
          <details className="cmp-facts"><summary>바로잡음 내역 (검증이 지운 것)</summary>
            <pre>{JSON.stringify({ classic: "problems" in r.classic ? r.classic.problems : r.classic, star: "problems" in r.star ? r.star.problems : r.star }, null, 2)}</pre>
          </details>
          {"facts" in r.star && r.star.facts && (
            <details className="cmp-facts"><summary>STAR 사실 (①단계 결과)</summary>
              <pre>{JSON.stringify(r.star.facts, null, 2)}</pre>
            </details>
          )}
        </section>
      ))}
    </div>
  );
}
