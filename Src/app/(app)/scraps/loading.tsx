import { PageSkeleton } from "@/components/ui/Skeleton";

// 머리는 ScrapsView 와 같은 글자로 (D031)
export default function Loading() {
  return <PageSkeleton title="스크랩" subtitle="다시 보고 싶은 대학·학과·직무·채용공고와 진로탐색 노트를 모아 둬요." layout="cards" scene="scraps" message="스크랩을 불러오고 있어요" sub="모아 둔 학과·대학·공고를 가져오는 중이에요." />;
}
