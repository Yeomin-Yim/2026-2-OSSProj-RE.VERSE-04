import { PageSkeleton } from "@/components/ui/Skeleton";

// 머리는 graph/page.tsx 기본 보기(진로 탐색)와 같은 글자·배치(lm)로 (D031)
export default function Loading() {
  return <PageSkeleton title="연결 그래프" subtitle="노드를 눌러 탐색하고, 내 프로젝트에 노트를 연결해요." className="lm" layout="graph" scene="graph" message="연결된 경험을 잇고 있어요" sub="프로젝트 기록과 학과·직무 정보를 불러오는 중이에요." />;
}
