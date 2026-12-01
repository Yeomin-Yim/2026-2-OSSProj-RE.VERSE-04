// 포트폴리오 '마지막으로 고친 때' 문구 (D107)

/** "방금" · "12분 전" · "오늘 오후 2:20" · "어제 오후 2:20" · "11월 28일" */
export function whenLabel(iso: string, now = new Date()): string {
  const t = new Date(iso);
  const min = Math.round((now.getTime() - t.getTime()) / 60_000);
  if (min < 1) return "방금";
  if (min < 60) return `${min}분 전`;
  const h = t.getHours(), clock = `${h < 12 ? "오전" : "오후"} ${h % 12 || 12}:${String(t.getMinutes()).padStart(2, "0")}`;
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(t)) / 86_400_000);
  if (days === 0) return `오늘 ${clock}`;
  if (days === 1) return `어제 ${clock}`;
  if (days < 7) return `${days}일 전`;
  return `${t.getMonth() + 1}월 ${t.getDate()}일`;
}
