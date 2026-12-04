import { PortfolioWizard, type PickProject } from "@/components/portfolio/PortfolioWizard";
import { cookies } from "next/headers";
import { checkProject, filterProjectRecords, isTemplateId, type PortfolioSource } from "@/lib/core/index.ts";
import { PF_PLACE, PF_PLACE_TTL, readPlace } from "@/components/portfolio/place";
import { getDisplayName, requireUser } from "@/lib/server/auth";
import { loadDictionary } from "@/lib/server/dictionary";
import { matching, tagLabel } from "@/lib/server/keywords/meta";
import { listProjects, listRecords } from "@/lib/server/projects";
import { getPortfolio, listOverviews } from "@/lib/server/student/portfolio";

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/**
 * 포트폴리오 만들기 (프로토타입 #/portfolio/1~3)
 *   ?step=1|2|3  ?type=portfolio-project|altform-dongguk-2027 (연결 그래프의 준비 정보에서 들어올 때)
 * 데이터: 내 프로젝트 · 기록 · 개요 · 기록 확인(그때그때 계산) + portfolios 표(저장)
 */
export default async function PortfolioPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const { supabase } = await requireUser();
  const [projects, records, overviews, portfolio, { dict }, userName] = await Promise.all([
    listProjects(supabase),
    listRecords(supabase),
    listOverviews(supabase),
    getPortfolio(supabase),
    loadDictionary(supabase),
    getDisplayName(),
  ]);

  const picks: PickProject[] = projects.map((p) => {
    const mine = records.filter((r) => r.project_id === p.id);
    const count = new Map<string, number>();
    for (const r of filterProjectRecords(mine, matching())) for (const t of r.tags) count.set(t.code, (count.get(t.code) ?? 0) + 1);
    const source: PortfolioSource = {
      id: p.id,
      title: p.title,
      topic: p.topic,
      start_date: p.start_date,
      end_date: p.end_date,
      overview: overviews[p.id] ?? {},
      records: [...mine].reverse().map((r) => ({ id: r.id, title: r.title, text: r.raw_text })),
      // 서로 다른 태그 코드가 같은 이름일 수 있어 이름으로 한 번 더 중복을 뺀다 (D138: 같은 key 오류)
      tags: [...new Set([...count].sort((a, b) => b[1] - a[1]).map(([code]) => tagLabel(code, dict)))],
    };
    // 증빙 고르기·대표 이미지용 자료 정보 (이미 읽은 기록에서 옮기기만 한다)
    const files = [...mine].reverse().map((r) => ({
      id: r.id, title: r.title, kind: r.kind, recorded_at: r.recorded_at, has_file: r.has_file, url: r.url, is_result: r.is_result,
    }));
    return { ...p, checks: checkProject({ start_date: p.start_date, end_date: p.end_date, records: mine, overview: overviews[p.id] }), source, files };
  });

  const type = one(sp.type);
  const explicit = !!one(sp.step) || !!type;
  const built = !!portfolio.built_at && portfolio.project_ids.some((id) => projects.some((p) => p.id === id));
  // 들어오기만 해서는 초안을 만들지 않는다: 만드는 건 언제나 1 형식 → 2 프로젝트 → 3 (D107, D041 되돌림)
  //   방금까지 보던 곳(같은 브라우저 세션 · 마지막 동작 1시간 안): 그 단계·프로젝트 그대로
  //   오랜만에(그 밖): 바로 편집 화면이 아니라 '이어서 할 초안' 카드부터
  const place = readPlace((await cookies()).get(PF_PLACE)?.value, Date.now(), PF_PLACE_TTL);
  // 3단계로 돌아가는 건 이어서 고칠 초안이 남아 있을 때만
  const recent = !!place && (place.step < 3 || built);
  const step = explicit ? Math.min(3, Math.max(1, Number(one(sp.step)) || 1)) : recent ? place!.step : 1;
  const welcome = !explicit && built && !recent;
  return (
    <PortfolioWizard
      projects={picks}
      initial={portfolio}
      initialStep={step as 1 | 2 | 3}
      initialType={isTemplateId(type) && type !== "portfolio-profile" ? type : null}
      initialCur={!explicit && recent ? place!.cur : null}
      welcome={welcome}
      userName={userName}
    />
  );
}
