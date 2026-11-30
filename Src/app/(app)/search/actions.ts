"use server";

import { requireUser } from "@/lib/server/auth";
import { loadSearchIndex } from "@/lib/server/search";
import type { SearchIndex } from "@/lib/core/search.ts";

/** 탑바 검색창을 처음 누를 때 한 번 받는 검색 색인 (D034). 실패하면 null — 화면은 프로젝트 제목만으로 찾는다. */
export async function getSearchIndex(): Promise<SearchIndex | null> {
  const { supabase } = await requireUser();
  try {
    return await loadSearchIndex(supabase);
  } catch (e) {
    console.error("검색 색인 불러오기 실패:", e);
    return null;
  }
}
