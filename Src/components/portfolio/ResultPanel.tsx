"use client";

// 포트폴리오 편집 오른쪽 칸: 대표 결과물 (D111)
//   전에는 '핵심 증빙자료'(모든 기록 체크) + '참고할 기록'(날짜순 목록)이라 무엇을 골라야 할지 알 수 없었다.
//   프로젝트 관리에서 '결과물로 표시'한 자료만 카드로 보여 주고, 켜 둔 것이 포트폴리오 증빙에 들어간다.
//   다른 자료·기록 원문은 접어 두고 필요할 때만 연다.

import Link from "next/link";
import { kindLabel, ymd } from "@/components/projects/format";
import { Icon } from "@/components/ui/Icon";
import { CoverImage } from "./CoverImage";
import type { FileInfo } from "./compose";

interface Props {
  pid: string;
  files: FileInfo[];
  chosen: string[];
  records: { id: string; title: string; text: string }[];
  onToggle: (fid: string) => void;
  onView: (fid: string) => void;
}

const fileIcon = (f: FileInfo) => (f.kind === "photo" ? "image" : f.kind === "link" ? "link" : f.kind === "memo" ? "pen" : "file");

export function ResultPanel({ pid, files, chosen, records, onToggle, onView }: Props) {
  const results = files.filter((f) => f.is_result);
  const others = files.filter((f) => !f.is_result);
  const otherOn = others.filter((f) => chosen.includes(f.id)).length;
  return (
    <div className="rp">
      <div className="rp-head">
        <h2>대표 결과물</h2>
        <p>프로젝트에서 <b>결과물로 표시</b>한 자료예요. 켜 둔 것이 포트폴리오 성과 쪽에 들어가고, AI 도 결과를 쓸 때 참고해요.</p>
      </div>

      {results.length ? (
        <ul className="rp-list">
          {results.map((f) => {
            const on = chosen.includes(f.id);
            return (
              <li key={f.id} className={"rp-card" + (on ? " on" : "")}>
                <button type="button" className="rp-thumb" onClick={() => onView(f.id)} aria-label={`${f.title} 보기`}>
                  {f.kind === "photo" && f.has_file
                    ? <CoverImage recordId={f.id} alt={f.title} className="rp-img" />
                    : <span className="rp-ico"><Icon name={fileIcon(f)} /></span>}
                </button>
                <div className="rp-body">
                  <b title={f.title}>{f.title}</b>
                  <small>{kindLabel(f.kind)} · {ymd(f.recorded_at)}{f.has_file ? " · 원본 파일" : f.url ? " · 링크" : ""}</small>
                  <label className="rp-switch">
                    <input type="checkbox" checked={on} onChange={() => onToggle(f.id)} />
                    <span className="rp-track" aria-hidden="true"><i /></span>
                    {on ? "포트폴리오에 넣음" : "넣지 않음"}
                  </label>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="rp-empty">
          <span className="rp-empty-ico" aria-hidden="true"><Icon name="star" /></span>
          <b>아직 결과물로 표시한 자료가 없어요</b>
          <p>발표 자료·완성 사진·만든 것 링크처럼 이 프로젝트를 대표하는 자료를 프로젝트 관리에서 <b>결과물로 표시</b>해 주세요.</p>
          <Link className="btn sm primary" href={`/projects/${pid}`}>결과물 고르러 가기</Link>
        </div>
      )}

      {others.length > 0 && (
        <details className="rp-more">
          <summary>다른 자료도 넣기 <small>{otherOn ? `${otherOn}개 넣음` : `${others.length}개`}</small></summary>
          <ul className="rp-mini">
            {others.map((f) => (
              <li key={f.id}>
                <label>
                  <input type="checkbox" checked={chosen.includes(f.id)} onChange={() => onToggle(f.id)} />
                  <span className="rp-mini-t">{f.title}<small>{kindLabel(f.kind)} · {ymd(f.recorded_at)}</small></span>
                </label>
                <button type="button" className="icon-btn" aria-label={`${f.title} 보기`} onClick={() => onView(f.id)}><Icon name="eye" /></button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {records.length > 0 && (
        <details className="rp-more">
          <summary>기록 원문 보기 <small>{records.length}개</small></summary>
          <ul className="rp-mini">
            {records.map((r) => (
              <li key={r.id}><button type="button" className="rp-rec" onClick={() => onView(r.id)}><Icon name="file" />{r.title}</button></li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
