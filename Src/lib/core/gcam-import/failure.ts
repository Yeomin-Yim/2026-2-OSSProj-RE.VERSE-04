// 거캠 가져오기 실패 처리 (D133). 순수 함수.
// 실패하면 '읽는 중'에 멈춰 두지 않고, 학생이 다음에 무엇을 하면 되는지 알려 준다.

/** 읽는 동안 imports.draft.failure 에 둔다. 묶기 단계가 draft 를 새로 쓰면 함께 사라진다 */
export interface ImportFailure {
  message: string;
  /** PDF가 서버에 없다: 다시 시도해도 소용없고 파일을 다시 올려야 한다 */
  missing: boolean;
  at: string;
  /** 실제 오류 문장 (개발자 확인용 · 화면에는 안 보여 준다). Vercel 로그는 금방 사라져서 DB에 남긴다 */
  detail?: string;
  /** 이 실행에서 겪은 오류들 (재시도로 넘긴 것 포함, 최근 5개) */
  log?: string[];
}

/** 한 번의 백그라운드 실행 안에서, 오류가 나면 이만큼 기다렸다 다시 해 본다. 다 쓰면 실패로 표시 */
export const IMPORT_RETRY_DELAYS_MS = [5_000, 15_000];

/** OpenAI 429·5xx 를 몇 번째로 다시 보내기 전에 기다릴 시간. retry-after(초)가 오면 따르되 20초를 넘기지 않는다 */
export function apiRetryDelayMs(attempt: number, retryAfter?: string | null): number {
  const s = Number(retryAfter);
  if (retryAfter && Number.isFinite(s) && s >= 0) return Math.min(20_000, Math.round(s * 1000));
  return [1_000, 3_000, 8_000][Math.min(attempt, 2)];
}

/** 학생에게 보여 줄 안내. 기술 오류 문장은 넣지 않는다 (서버 로그에만 남긴다) */
export function importFailureMessage(missing: boolean): string {
  return missing
    ? "PDF 파일이 끝까지 올라가지 않았어요. 인터넷 연결을 확인한 뒤 '다른 파일로'를 눌러 같은 PDF를 한 번 더 올려 주세요. 지금까지 쓴 기록은 그대로예요."
    : "회고록 글자를 읽다가 잠깐 문제가 생겼어요. 잠시 뒤 '다시 시도'를 눌러 주세요. 이미 읽은 쪽은 저장돼 있어서 이어서 읽어요.";
}

/** 지운 가져오기를 물었을 때 */
export const IMPORT_GONE_MESSAGE = "이 회고록 가져오기는 더 이상 없어요. '다른 파일로'를 눌러 PDF를 다시 올려 주세요. 이미 저장된 노트는 그대로예요.";
