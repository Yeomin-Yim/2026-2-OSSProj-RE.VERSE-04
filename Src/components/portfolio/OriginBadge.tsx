// 글 출처 배지. "개요 + 기록 발췌"처럼 출처가 둘이면 조각마다 제 색을 칠한다 (전에는 배경 그라데이션을 60%에서 고정으로 나눠 글자와 색 경계가 어긋났다)
import { ORIGIN_HINT, ORIGIN_LABEL, type Origin } from "./compose";

export function OriginBadge({ origin, quiet = false }: { origin: Origin; quiet?: boolean }) {
  const cls = "origin-badge" + (quiet ? " quiet" : "");
  if (!origin.endsWith("+record")) return <span className={cls + " " + origin} title={ORIGIN_HINT[origin]}>{ORIGIN_LABEL[origin]}</span>;
  const base = origin.replace("+record", "") as Origin;
  const [head] = ORIGIN_LABEL[origin].split(" + ");
  return (
    <span className={cls + " split"} title={ORIGIN_HINT[origin]}>
      <i className={base}>{head}</i>
      <i className="record">+ 기록 발췌</i>
    </span>
  );
}
