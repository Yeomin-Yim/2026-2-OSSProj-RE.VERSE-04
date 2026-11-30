// PostgREST .in(...) 값 묶기 (순수 함수, 테스트 대상)

/**
 * .in("surface", …) 는 값이 URL 에 실린다. 한글은 인코딩하면 글자당 9바이트라 200개씩 묶으면 URL 이 한도(약 8~16KB)를 넘어
 * 'fetch failed' 로 끊긴다 — 후보가 많은 긴 프로젝트에서 키워드 정리가 매번 실패하던 원인 (D060). URL 길이 기준으로 나눈다.
 */
export function chunkByUrlLength(values: string[], maxBytes = 6000): string[][] {
  const out: string[][] = [];
  let cur: string[] = [], size = 0;
  for (const v of values) {
    const n = encodeURIComponent(v).length + 3;
    if (cur.length && (size + n > maxBytes || cur.length >= 200)) { out.push(cur); cur = []; size = 0; }
    cur.push(v); size += n;
  }
  if (cur.length) out.push(cur);
  return out;
}
