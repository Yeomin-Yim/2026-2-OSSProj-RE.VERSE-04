// 학교생활기록부 대체 서식 (프로토타입 altSheet) — 편집 / 미리보기 / 인쇄
// 프로젝트 포트폴리오 문서는 LandscapeDocument.tsx (A4 가로, D015)

import { LoadingDots } from "@/components/ui/LoadingDots";
import { Icon } from "@/components/ui/Icon";
import { TEMPLATES, type AltRow } from "@/lib/core/index.ts";
import type { AltEdu, AltForm } from "@/lib/server/student/portfolio";
import { altWarnings, originClass, ORIGIN_LABEL, type Origin } from "./compose";

/** 대체서식 한 행 + 활동내용 출처 (jsonb 라 서버 변경 없이 같이 저장된다) */
export type AltRowX = AltRow & { src?: Origin };

const CIRC = ["①", "②", "③", "④", "⑤", "⑥", "⑦"];

const NO_EDU: AltEdu = { foreign: false, foreignIn: "", foreignOut: "", ged: false, gedDate: "", abroad: false, abroadIn: "", abroadOut: "" };
const nextYear = () => String(new Date().getFullYear() + 1);

export function AltSheet({ alt, name, edit, onHead, onRow, onDel, onAdd, onOath, onFill, canFill, onAi, aiBusy = [], onMeta, onEdu }: {
  alt: AltForm; name: string; edit: boolean;
  /** 대학 이름 · 학년도 (D114) */
  onMeta?: (k: "school" | "year", v: string) => void;
  /** 학력정보 (D114) */
  onEdu?: (next: AltEdu) => void;
  /** ✦ AI로 쓰기 (D110) · 쓰는 중인 행 번호 */
  onAi?: (i: number) => void;
  aiBusy?: number[];
  onFill?: (i: number) => void;
  canFill?: (row: AltRowX) => boolean;
  onHead?: (k: "track" | "unit", v: string) => void;
  onRow?: (i: number, k: keyof AltRow, v: string) => void;
  onDel?: (i: number) => void;
  onAdd?: () => void;
  onOath?: (v: boolean) => void;
}) {
  const t = TEMPLATES["altform-dongguk-2027"];
  const lim = t.contentLimit ?? 100;
  const cols = t.columns!;
  const oath = alt.oath ? "☑" : "☐";
  const band = (s: string) => <div className="af-band">{s}</div>;
  const school = (alt.school ?? "").trim(), year = (alt.year ?? "").trim() || nextYear();
  const edu = { ...NO_EDU, ...(alt.edu ?? {}) };
  const setEdu = (patch: Partial<AltEdu>) => onEdu?.({ ...edu, ...patch });
  // 날짜: 편집은 달력 칸, 인쇄는 "2026년 03월 02일"
  const date = (k: "foreignIn" | "foreignOut" | "gedDate" | "abroadIn" | "abroadOut") => {
    if (edit) return <input type="date" className="af-in af-date-in" value={edu[k]} onChange={(e) => setEdu({ [k]: e.target.value })} aria-label="날짜" />;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(edu[k]);
    return m ? `${m[1]}년 ${m[2]}월 ${m[3]}일` : <>년 &nbsp;&nbsp; 월 &nbsp;&nbsp; 일</>;
  };
  const chk = (k: "foreign" | "ged" | "abroad", label: string) => edit
    ? <label className="af-chk"><input type="checkbox" checked={edu[k]} onChange={(e) => setEdu({ [k]: e.target.checked })} />{label}</label>
    : <>{edu[k] ? "☑" : "☐"} {label}</>;
  const head = (k: "track" | "unit", ph: string) =>
    edit ? <input className="af-in" value={alt.head[k]} placeholder={ph} onChange={(e) => onHead?.(k, e.target.value)} /> : alt.head[k] || " ";
  return (
    <div className="af-sheet">
      {/* 대학마다 틀은 거의 같다: 동국대 띠를 없애고 대학 이름·학년도는 학생이 적는다 (D114) */}
      <p className="af-warnline">※ 본 서식은 참고용이며, 원서접수 시 온라인 입력 후 출력하여 제출합니다. 지원 대학의 모집요강 양식을 꼭 확인하세요.</p>
      {edit ? (
        <div className="af-meta-in no-print">
          <label><span>학년도</span><input className="af-in" value={alt.year ?? ""} placeholder={nextYear()} maxLength={4} inputMode="numeric" onChange={(e) => onMeta?.("year", e.target.value.replace(/\D/g, ""))} /></label>
          <label><span>대학</span><input className="af-in" value={alt.school ?? ""} placeholder="OO대학교" maxLength={30} onChange={(e) => onMeta?.("school", e.target.value)} /></label>
        </div>
      ) : null}
      <h1 className="af-title"><small>{year}학년도 {school || "OO대학교"} 수시모집</small>학교생활기록부 대체 서식(선택)</h1>
      <table className="af-head"><tbody>
        <tr><th>전 형 명</th><td>{head("track", "예: 학생부종합(○○전형)")}</td><th>모집단위</th><td>{head("unit", "예: 산업디자인학과")}</td></tr>
        <tr><th>성 &nbsp; 명</th><td><i className="af-blind">{name} ( 평가 시 해당정보 블라인드 )</i></td><th>수험번호</th><td><i className="af-blind">( 평가 시 해당정보 블라인드 )</i></td></tr>
      </tbody></table>
      {band("학력정보")}
      <table className="af-edu"><tbody>
        <tr><td colSpan={4} className="chk">{chk("foreign", "외국소재 고등학교 졸업(예정)자 및 국내 학력인정 외국교육기관 졸업(예정)자")}</td></tr>
        <tr><th>고교 입학일</th><td>{date("foreignIn")}</td><th>고교 졸업일</th><td>{date("foreignOut")}</td></tr>
        <tr><td colSpan={4} className="chk">{chk("ged", "검정고시 합격자")}</td></tr>
        <tr><th>합격일</th><td colSpan={3}>{date("gedDate")}</td></tr>
        <tr><td colSpan={4} className="chk">{chk("abroad", "국내 고등학교 졸업(예정)자 중 국외 고교 재학 경험이 있는 자 (1학기 이상)")}</td></tr>
        <tr><th>고교 입학일</th><td>{date("abroadIn")}</td><th>고교 졸업일</th><td>{date("abroadOut")}</td></tr>
      </tbody></table>
      {band("작성 유의사항")}
      <div className="af-box">{(t.rules ?? []).map((r, i) => <p key={i} className={/참고용/.test(r) ? "af-strong" : undefined}>{CIRC[i]} {r}</p>)}</div>
      {band("목록표 및 증빙자료 작성방법")}
      <div className="af-box small">
        <p>[증빙자료 목록표] 증빙자료 목록이 5건 이상일 경우, 연번을 추가하여 작성가능</p>
        <p>① 활동명 : 교과/비교과 활동의 명칭을 기재하고, 유사한 성격의 활동은 1개의 활동명으로 기재</p>
        <p>② 활동기간 : 고등학교 기간 동안의 교과/비교과 활동을 기재</p>
        <p>③ 활동내용 : 활동(발행)기관명 기재 금지 / 객관적 사실만 서술 가능 (100자 이내)</p>
        <p>④ 활동(발행)기관 : 활동기관(증빙자료 발행처) 기재</p>
        <p>⑤ 해당 페이지 : 활동명에 해당하는 증빙자료 페이지 번호 기재</p>
        <p>[증빙자료] A4용지 단면 기준 10페이지 이내 제출 가능(축소/양면 복사 금지) · 목록표의 활동(연번) 순서와 증빙자료의 순서가 일치</p>
      </div>
      {band("증빙자료 목록표")}
      <table className="af-list">
        <thead><tr><th className="no">연번</th><th>① 활동명</th><th>② 활동기간<br /><small>( 년 월 일 ~ 년 월 일)</small></th><th>③ 활동내용<br /><small>(100자 이내)</small></th><th>④ 활동(발행)기관</th><th className="pg">⑤<br />해당 페이지</th></tr></thead>
        <tbody>
          {(alt.rows as AltRowX[]).map((row, i) => (
            <tr key={i}>
              <td className="no">{i + 1}{edit && <button className="af-del" onClick={() => onDel?.(i)} aria-label="행 삭제" title="행 삭제">×</button>}</td>
              {cols.map((c) => (
                <td key={c.key} className={c.key === "content" ? "ct" : undefined}>
                  {!edit ? row[c.key] : c.area ? (
                    <>
                      <textarea className="af-in" rows={3} value={row[c.key]} placeholder={c.ph} onChange={(e) => onRow?.(i, c.key, e.target.value)} />
                      <div className={"cnt" + (row.content.length > lim ? " over" : "")}>{row.content.length} / {lim}</div>
                      <div className="af-meta no-print">
                        {row.content.trim() && row.src && row.src !== "edited" && <span className={"origin-badge " + originClass(row.src)}>{ORIGIN_LABEL[row.src]}</span>}
                        {altWarnings(row.content, lim).map((w) => <span key={w} className="af-warn">{w}</span>)}
                        {canFill?.(row) && onAi && (
                          <button type="button" className="btn ghost af-ai" disabled={aiBusy.includes(i)} onClick={() => onAi(i)}>
                            {aiBusy.includes(i) ? <><Icon name="sparkle" />쓰는 중<LoadingDots /></> : <><Icon name="sparkle" />{row.content.trim() ? "AI로 다시 쓰기" : "AI로 쓰기"}</>}
                          </button>
                        )}
                        {!row.content.trim() && canFill?.(row) && <button type="button" className="btn ghost" onClick={() => onFill?.(i)}>기록에서 채우기</button>}
                      </div>
                    </>
                  ) : <input className="af-in" value={row[c.key]} placeholder={c.ph} onChange={(e) => onRow?.(i, c.key, e.target.value)} />}
                </td>
              ))}
            </tr>
          ))}
          {!edit && <tr className="dots"><td className="no">..</td>{cols.map((c) => <td key={c.key} />)}</tr>}
        </tbody>
      </table>
      {edit && (
        <div className="af-rowbtns no-print">
          <button className="btn ghost" onClick={onAdd} disabled={alt.rows.length >= (t.maxRows ?? 10)}>+ 행(연번) 추가</button>
          <span className="hint">기본 {t.minRows}행 · 최대 {t.maxRows}행 · 활동내용 {lim}자 이내</span>
        </div>
      )}
      <p className="af-attach">※ 첨부 : 증빙자료 총 ( &nbsp;&nbsp;&nbsp;&nbsp; )페이지(단면 기준 10매 이내)</p>
      <div className="af-foot">■ 유의사항<br />※ <b className="af-strong">본 서식은 참고용이며, 원서접수 시 온라인 입력 후 출력 제출하여야 합니다.</b><br />※ 증빙자료 목록표 뒷장에 증빙자료(A4 단면 10매 이내)를 첨부하여 제출</div>
      {band("지원자 확인 서약")}
      <div className="af-oath">
        <p>
          본인은 학교생활기록부 대체 서식 작성에 관한 유의사항을 숙지했으며, 유의사항 위반에 따른 조치에 대해서는 이의를 제기하지 않겠습니다. 또한 학교생활기록부 대체 서식에 작성된 내용에 거짓이 없음을 확인하고 추후 허위 사실 기재나 기타 부적절한 사실이 발견될 경우 불합격, 합격취소 등의 불이익에 대해서는 지원자 본인에게 책임이 있음을 확인합니다.{" "}
          {edit ? <label className="af-agree"><input type="checkbox" checked={alt.oath} onChange={(e) => onOath?.(e.target.checked)} /> 동의</label> : `(동의 ${oath})`}
        </p>
        <p className="af-date">{new Date().getFullYear()}년 OO월 OO일 &nbsp;&nbsp;&nbsp; 지원자 확인 완료 {oath}</p>
        <p className="af-to">{(school || "OO대학교").split("").join(" ")} 총 장 귀하</p>
      </div>
    </div>
  );
}
