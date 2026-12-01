"use client";

// 오랜만에 포트폴리오를 열었을 때: 바로 편집 화면이 아니라 '이어서 할 초안'을 먼저 보여 준다 (D107)
//   무엇을 · 언제까지 하고 있었는지 보고 고른다. 들어오기만 해서는 AI 가 돌지 않는다.

import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { whenLabel } from "./whenLabel";

interface Props {
  template: string;
  variant: string | null;
  titles: string[];
  updatedAt: string | null;
  gone: number;
  stalled: number;
  onContinue: () => void;
  onRestart: () => void;
}

export function ResumeCard({ template, variant, titles, updatedAt, gone, stalled, onContinue, onRestart }: Props) {
  // 시각은 학생 기기 시간대로 (서버에서 그리면 시간대가 달라 hydration 이 어긋난다)
  const [when, setWhen] = useState<string | null>(null);
  useEffect(() => { if (updatedAt) setWhen(whenLabel(updatedAt)); }, [updatedAt]);
  const shown = titles.slice(0, 3), more = titles.length - shown.length;

  return (
    <section className="pf-resume" aria-labelledby="resume-title">
      <div className="resume-card">
        <div className="resume-art" aria-hidden="true">
          <div className="rs-sheet s3" />
          <div className="rs-sheet s2" />
          <div className="rs-sheet s1">
            <i className="rs-band" />
            <i className="rs-line w70" />
            <i className="rs-line w45" />
            <span className="rs-cols"><i /><i /></span>
            <i className="rs-pen"><Icon name="pen" /></i>
          </div>
        </div>

        <div className="resume-body">
          <span className="resume-eyebrow"><i />이어서 하기</span>
          <h1 id="resume-title">지난번에 만들던 포트폴리오가 있어요</h1>
          <p className="resume-meta">
            <span>{template}</span>
            {variant && <><b aria-hidden="true">·</b><span>{variant}</span></>}
            <b aria-hidden="true">·</b><span>프로젝트 {titles.length}개</span>
          </p>

          <ul className="resume-projects" aria-label="담긴 프로젝트">
            {shown.map((t, i) => <li key={t + i}><span>{String(i + 1).padStart(2, "0")}</span>{t}</li>)}
            {more > 0 && <li className="more">외 {more}개</li>}
          </ul>

          {(gone > 0 || stalled > 0) && (
            <ul className="resume-flags">
              {gone > 0 && <li><Icon name="info" />담았던 프로젝트 {gone}개는 지워져서 빠져요</li>}
              {stalled > 0 && <li className="warm"><Icon name="sparkle" />AI 초안을 쓰다 멈춘 프로젝트가 {stalled}개 있어요</li>}
            </ul>
          )}

          <div className="resume-actions">
            <button className="btn primary resume-go" onClick={onContinue}>
              이어서 고치기 <Icon name="arrowR" />
            </button>
            <button className="resume-restart" onClick={onRestart}>
              처음부터 고르기<small>형식·프로젝트를 다시 골라요 · 쓴 글은 남아요</small>
            </button>
          </div>
          <p className="resume-when" aria-live="polite">{when ? <>마지막으로 고친 때 <b>{when}</b></> : " "}</p>
        </div>
      </div>
    </section>
  );
}
