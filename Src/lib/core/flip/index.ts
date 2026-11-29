// 점수판(스플릿 플랩)처럼 글자가 돌다가 멈추는 전환 (판단기록 D023).
// 순수 함수: (이전 글, 다음 글, 진행 0..1, 씨앗) → 지금 보일 글. 같은 입력이면 같은 결과.

const LATIN = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const HANGUL = "가나다라마바사아자차카타파하기록로그인클릭해서눌러";

const isHangul = (ch: string) => /[가-힣]/.test(ch);

function hash(a: number, b: number, c: number): number {
  let h = (a * 374761393 + b * 668265263 + c * 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** 칸 i 가 돌기 시작·멈추는 시점(0..1). 왼쪽 칸부터 차례로 멈춘다 */
export function flipWindow(i: number, len: number): { start: number; stop: number } {
  const k = len <= 1 ? 0 : i / (len - 1);
  return { start: k * 0.3, stop: 0.35 + k * 0.6 };
}

export function flipFrame(from: string, to: string, t: number, seed = 0): string {
  const a = [...from], b = [...to];
  if (t >= 1) return to;
  if (t <= 0) return from;
  const len = Math.max(a.length, b.length);
  const tick = Math.floor(t * 40); // 초당이 아니라 진행 기준으로 글자가 바뀐다
  let out = "";
  for (let i = 0; i < len; i++) {
    const fa = a[i] ?? " ", tb = b[i] ?? " ";
    const { start, stop } = flipWindow(i, len);
    if (t >= stop) out += tb;
    else if (t < start || (fa === " " && tb === " ")) out += fa;
    else {
      const pool = isHangul(tb) || (tb === " " && isHangul(fa)) ? HANGUL : LATIN;
      out += pool[hash(seed, i, tick) % pool.length];
    }
  }
  return out.replace(/\s+$/, "");
}

/** 글자 하나씩 찍기: 경과 ms 에 맞춰 앞에서부터 */
export function typed(text: string, ms: number, perChar = 45): string {
  const chars = [...text];
  return chars.slice(0, Math.max(0, Math.min(chars.length, Math.floor(ms / perChar)))).join("");
}
