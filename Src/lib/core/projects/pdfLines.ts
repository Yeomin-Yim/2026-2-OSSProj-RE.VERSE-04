// PDF 한 쪽의 글 조각 → 줄이 살아 있는 글 (D061)
// pdf.js 의 기본 추출은 조각 끝 표시(hasEOL)만 보고 줄을 나눈다. PPT 를 PDF 로 바꾼 파일은 글상자 사이에 그 표시가 없어
// "막연합니다미래에"처럼 서로 다른 글상자가 한 줄로 붙는다. 조각의 위치(y)가 바뀌면 줄을 바꾸고, 멀리 떨어지면 문단을 나눈다.
// 조각 순서는 pdf.js 가 준 순서(글상자 순서)를 그대로 쓴다: 위치로 다시 정렬하면 나란히 놓인 글상자의 줄이 서로 섞인다.

export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  hasEOL?: boolean;
}

/** 줄이 바뀌었다고 볼 세로 거리 (글자 크기 대비) */
const NEW_LINE = 0.5;
/** 문단이 바뀌었다고 볼 세로 거리 (글자 크기 대비) */
const NEW_BLOCK = 2.2;
/** 같은 줄에서 띄어쓰기를 넣을 가로 틈 (글자 크기 대비) */
const SPACE_GAP = 0.25;

export function pageText(items: PdfTextItem[]): string {
  let out = "";
  let prev: PdfTextItem | null = null;
  const breakLine = (blank: boolean) => {
    out = out.replace(/[ \t]+$/, "");
    if (!out) return;
    if (!out.endsWith("\n")) out += "\n";
    if (blank && !out.endsWith("\n\n")) out += "\n";
  };

  for (const it of items) {
    if (!it.str) {
      // 빈 조각은 줄 끝 표시로만 쓴다
      if (it.hasEOL) breakLine(false);
      continue;
    }
    if (prev) {
      const size = Math.max(prev.fontSize, it.fontSize, 1);
      const dy = Math.abs(it.y - prev.y);
      const backward = it.x < prev.x + prev.width - size; // 같은 높이인데 앞 조각이 끝나기 전 자리로 돌아왔다 = 다른 글상자
      if (dy > size * NEW_BLOCK) breakLine(true);
      else if (dy > size * NEW_LINE || backward) breakLine(false);
      else if (!out.endsWith("\n")) {
        const gap = it.x - (prev.x + prev.width);
        if (gap > size * SPACE_GAP && !/\s$/.test(out) && !/^\s/.test(it.str)) out += " ";
      }
    }
    out += it.str;
    if (it.hasEOL) breakLine(false);
    prev = it;
  }
  return out
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
