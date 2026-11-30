"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { logout } from "@/app/login/actions";
import { getSearchIndex } from "@/app/(app)/search/actions";
import { Icon, type IconName } from "@/components/ui/Icon";
import { searchAll, splitMatch, type SearchGroup, type SearchIndex } from "@/lib/core/search.ts";

interface Props {
  userName: string;
  projects: { id: string; title: string; topic: string | null }[];
}

const GROUP_ICON: Record<SearchGroup, IconName> = { "프로젝트": "home", "자료": "file", "자료 내용": "file", "진로탐색 노트": "pen" };
/** 색인을 이만큼 지나면 다음에 검색창을 누를 때 다시 받는다 (새로 올린 자료 반영) */
const INDEX_TTL_MS = 60_000;

function Marked({ text, q }: { text: string; q: string }) {
  return <>{splitMatch(text, q).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}</>;
}

/**
 * 위쪽 바: 전역 검색(프로젝트 · 자료 제목 · 자료 내용 · 진로탐색 노트, D034) + 사용자 메뉴.
 * 색인이 오기 전에는 레이아웃이 넘겨준 프로젝트 목록만으로 찾는다.
 */
export function Topbar({ userName, projects }: Props) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [index, setIndex] = useState<SearchIndex | null>(null);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const loadedAt = useRef(0);
  const bar = useRef<HTMLElement>(null);

  // 바깥을 누르면 검색 결과와 메뉴를 닫는다
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!bar.current?.contains(e.target as Node)) { setQuery(""); setMenuOpen(false); }
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  function warm() {
    if (loading || Date.now() - loadedAt.current < INDEX_TTL_MS) return;
    setLoading(true);
    getSearchIndex()
      .then((ix) => { if (ix) { setIndex(ix); loadedAt.current = Date.now(); } })
      .catch(() => {})
      .finally(() => setLoading(false));
  }

  const q = query.trim();
  const hits = q ? searchAll(index ?? { projects, records: [], notes: [] }, q) : [];
  const pick = Math.min(active, Math.max(0, hits.length - 1));

  function go(href: string) {
    setQuery("");
    router.push(href);
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") { setQuery(""); return; }
    if (!hits.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((pick + 1) % hits.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((pick - 1 + hits.length) % hits.length); }
    else if (e.key === "Enter") { e.preventDefault(); go(hits[pick].href); }
  }

  return (
    <header className="topbar" ref={bar}>
      <div className="search">
        <Icon name="search" />
        <input
          value={query}
          onFocus={warm}
          onChange={(e) => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={onKey}
          placeholder="프로젝트 · 자료 · 노트 검색"
          autoComplete="off"
          aria-label="프로젝트, 자료, 노트 검색"
          role="combobox"
          aria-expanded={!!q}
          aria-controls="search-pop"
        />
        {q && (
          <div className="search-pop" id="search-pop" role="listbox">
            {hits.length === 0 && (
              <div className="empty">{loading && !index ? "자료를 불러오는 중이에요…" : "찾은 결과가 없어요."}</div>
            )}
            {hits.map((h, i) => (
              <div key={h.key}>
                {(i === 0 || hits[i - 1].group !== h.group) && <h6>{h.group}</h6>}
                <button
                  role="option"
                  aria-selected={i === pick}
                  className={i === pick ? "on" : ""}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(h.href)}
                >
                  <Icon name={GROUP_ICON[h.group]} />
                  <span className="search-hit">
                    <span><Marked text={h.label} q={q} /></span>
                    {h.sub && <small><Marked text={h.sub} q={q} /></small>}
                  </span>
                </button>
              </div>
            ))}
            {index === null && !loading && hits.length > 0 && <div className="empty">지금은 프로젝트 이름만 찾았어요.</div>}
          </div>
        )}
      </div>

      <div className="user">
        <button className="user-btn" onClick={() => setMenuOpen((open) => !open)}>
          <span className="avatar">{userName.charAt(0)}</span>
          <span className="nm">{userName}님</span>
          <Icon name="chevD" />
        </button>
        {menuOpen && (
          <div className="menu">
            <button onClick={() => logout()}><Icon name="user" />로그아웃</button>
          </div>
        )}
      </div>
    </header>
  );
}
