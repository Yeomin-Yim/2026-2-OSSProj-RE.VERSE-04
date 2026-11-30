import { createTagger, type RuleDict, type Tagger } from "@/lib/core/index.ts";
import type { Db } from "./auth";

let cached: { dict: RuleDict; tagger: Tagger } | null = null;

/**
 * 활성 규칙 사전(tag_dictionary.active)과 컴파일된 태거.
 * 버전만 먼저 가볍게 읽고, 활성 버전이 바뀌었을 때만 사전 전체를 다시 받아 태거를 새로 만든다 (D057: 사전이 바뀌어도 서버가 옛 사전을 쓰던 문제)
 */
export async function loadDictionary(db: Db): Promise<{ dict: RuleDict; tagger: Tagger }> {
  const head = await db.from("tag_dictionary").select("version").eq("active", true).single();
  if (head.error) throw new Error("규칙 사전을 읽지 못했습니다: " + head.error.message);
  if (cached && cached.dict.version === head.data.version) return cached;

  const { data, error } = await db.from("tag_dictionary").select("dict").eq("active", true).single();
  if (error) throw new Error("규칙 사전을 읽지 못했습니다: " + error.message);
  const dict = data.dict as RuleDict;
  cached = { dict, tagger: createTagger(dict) };
  return cached;
}
