import { LoadingScene } from "@/components/ui/Skeleton";

// 머리는 projects/layout.tsx 에 있으므로, 여기서는 내용 자리에 로딩 장면만 (D032)
export default function Loading() {
  return <LoadingScene kind="projects" message="프로젝트 기록을 모으고 있어요" sub="내 프로젝트와 자료를 정리해서 보여 드릴게요." />;
}
