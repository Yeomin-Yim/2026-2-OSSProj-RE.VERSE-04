import { PageSkeleton } from "@/components/ui/Skeleton";

// 포트폴리오는 단계마다 큰 제목이 달라, 실제 화면 맨 위 줄("RE:Cord › 포트폴리오 만들기")을 같게 그린다 (D031)
export default function Loading() {
  return <PageSkeleton title="포트폴리오 만들기" crumb layout="steps" scene="portfolio" message="포트폴리오를 준비하고 있어요" sub="프로젝트 기록과 저장한 초안을 불러오는 중이에요." />;
}
