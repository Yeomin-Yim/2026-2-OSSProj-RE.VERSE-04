// A4 세로 포트폴리오 쪽 배치 (D144, 순수 계산 — tests/portfolio-ui/purpose.test.ts)
//   섹션마다 새 쪽에서 시작하고, 본문 블록을 잰 높이 순서대로 채운다.
//   넘치면 같은 섹션의 '이어지는 쪽'(사이드 패널은 짧은 이어짐 패널)을 만든다.
//   keep 블록(단계·장 제목)은 다음 블록과 함께 들어갈 자리가 없으면 다음 쪽으로 넘긴다 (제목만 쪽 끝에 남지 않게).

export interface Page { section: string; cover?: boolean; first: boolean; ids: string[] }

export function paginate(secs: { key: string; cover?: unknown; blocks: { id: string; keep?: boolean }[] }[], h: (id: string) => number, H: number): Page[] {
  const pages: Page[] = [];
  for (const sec of secs) {
    if (sec.cover) { pages.push({ section: sec.key, cover: true, first: true, ids: [] }); continue; }
    let page: Page = { section: sec.key, first: true, ids: [] };
    pages.push(page);
    let used = 0;
    sec.blocks.forEach((b, i) => {
      const next = sec.blocks[i + 1];
      const need = h(b.id) + (b.keep && next ? h(next.id) : 0);
      if (used > 0 && used + need > H) { page = { section: sec.key, first: false, ids: [] }; pages.push(page); used = 0; }
      page.ids.push(b.id);
      used += h(b.id);
    });
  }
  return pages;
}
