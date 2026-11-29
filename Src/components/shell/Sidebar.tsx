"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { Icon, Logo, type IconName } from "@/components/ui/Icon";

// short: 휴대폰 아래 탭 바에서 쓰는 짧은 이름 (D046)
const NAV: { href: string; icon: IconName; label: string; short: string }[] = [
  { href: "/projects", icon: "home", label: "프로젝트 관리", short: "프로젝트" },
  { href: "/graph", icon: "graph", label: "연결 그래프", short: "그래프" },
  { href: "/scraps", icon: "star", label: "스크랩", short: "스크랩" },
  { href: "/portfolio", icon: "file", label: "포트폴리오 만들기", short: "포트폴리오" },
];

export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="sidebar">
      <Link className="logo" href="/projects" aria-label="RE:Cord 홈 (프로젝트 관리)">
        <span className="logo-row"><Logo height={32} /></span>
      </Link>
      <nav className="nav">
        {NAV.map((item) => (
          <Link key={item.href} href={item.href} className={pathname.startsWith(item.href) ? "active" : ""} aria-label={item.label}>
            <Icon name={item.icon} /><span className="nav-l">{item.label}</span><span className="nav-s" aria-hidden="true">{item.short}</span>
            <Pending />
          </Link>
        ))}
      </nav>
      <div className="side-foot">RE:Cord 웹 서비스<br />기록은 내 계정에 저장돼요.</div>
    </aside>
  );
}

/** 메뉴를 누른 뒤 다음 화면이 오기 전까지: 그 메뉴 옆 작은 점 + 화면 맨 위 진행 막대 (누른 즉시 반응이 보이게) */
function Pending() {
  const { pending } = useLinkStatus();
  return pending ? (
    <>
      <span className="nav-dot" aria-hidden="true" />
      <span className="route-bar" role="progressbar" aria-label="화면 불러오는 중" />
    </>
  ) : null;
}
