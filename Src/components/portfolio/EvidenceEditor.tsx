"use client";

// 문서에 들어갈 사진: 순서 · 배치(크게/나란히) · 캡션 · 빼기 (D138)
//   사진은 프로젝트 기록에 올린 자료에서만 온다 (원본과 포트폴리오를 섞지 않는다). 넣기는 위 '대표 결과물'·'다른 자료도 넣기'에서.
//   순서 = content[pid].evidence 배열 순서, 캡션 = captions[id], 배치 = layout[id]. 모두 portfolios.content 에 저장된다.

import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { ymd } from "@/components/projects/format";
import { CoverImage } from "./CoverImage";
import type { FileInfo, ProjectContent } from "./compose";
import { PhotoUpload } from "./PhotoUpload";
import { figuresOf, placeOptions, type Purpose } from "./purpose";

interface Props {
  pid: string;
  purpose: Purpose;
  files: FileInfo[];
  content: ProjectContent | undefined;
  projectTitle: string;
  onChange: (patch: Partial<ProjectContent>) => void;
  /** 새로 올린 사진을 문서에 넣는다 (업로드가 끝난 뒤의 최신 내용 기준) */
  onAdd: (recordIds: string[]) => void;
}

export function EvidenceEditor({ pid, purpose, files, content, projectTitle, onChange, onAdd }: Props) {
  const places = placeOptions(purpose);
  const ev = content?.evidence ?? [];
  const byId = new Map(files.map((f) => [f.id, f]));
  const photos = ev.map((id) => byId.get(id)).filter((f): f is FileInfo => !!f && f.kind === "photo" && f.has_file);
  // 기본 배치(유형별)를 보여 주기 위해 문서와 같은 계산을 쓴다
  const { hero, figs } = figuresOf(content, files, purpose);
  const sizeOf = (id: string) => (hero?.file.id === id ? hero.size : figs.find((g) => g.file.id === id)?.size ?? "small");
  const shown = new Set([...(hero ? [hero.file.id] : []), ...figs.map((g) => g.file.id)]);

  const move = (id: string, d: number) => {
    const i = ev.indexOf(id);
    // 사진끼리만 자리를 바꾼다 (문서·링크 증빙 순서는 그대로)
    const pi = photos.findIndex((f) => f.id === id), pj = pi + d;
    if (i < 0 || pj < 0 || pj >= photos.length) return;
    const other = photos[pj].id, k = ev.indexOf(other);
    const next = [...ev];
    [next[i], next[k]] = [next[k], next[i]];
    onChange({ evidence: next });
  };
  return (
    <div className="evx">
      <h2>문서에 넣을 사진 <small className="hint">{photos.length}장</small></h2>
      <p>{purpose === "gcam"
        ? "과정 사진은 '조사·기획·제작 과정'에, 결과물로 표시한 사진은 '결과물'에 들어가요. 위아래로 시간 순서를 맞추고, 무엇을 배운 장면인지 캡션을 적어 주세요."
        : "대표 이미지 한 장을 크게, 나머지는 '증빙 자료'에 최대 4장 나란히 넣어요. 무엇을 증명하는 자료인지 캡션을 짧게 적어 주세요."} '위치'에서 원하는 칸 바로 다음으로 옮길 수 있어요.</p>
      <PhotoUpload projectId={pid} projectTitle={projectTitle} onUploaded={onAdd} />
      {photos.length ? (
        <ul className="evx-list">
          {photos.map((f, i) => {
            const size = sizeOf(f.id);
            return (
              <li key={f.id} className="evx-item">
                <span className="evx-thumb"><CoverImage recordId={f.id} alt={f.title} /></span>
                <div className="evx-body">
                  <b title={f.title}>{f.title}</b>
                  <input value={content?.captions?.[f.id] ?? ""} maxLength={80} placeholder="캡션 (예: 2차 인터뷰 뒤 고친 화면)" aria-label={`${f.title} 캡션`}
                    onChange={(e) => onChange({ captions: { ...(content?.captions ?? {}), [f.id]: e.target.value } })} />
                  <select className="evx-place" aria-label={`${f.title} 위치`} value={content?.place?.[f.id] ?? ""}
                    onChange={(e) => onChange({ place: { ...(content?.place ?? {}), [f.id]: e.target.value } })}>
                    {places.map((o) => <option key={o.value} value={o.value}>{o.value ? "위치: " : ""}{o.label}</option>)}
                  </select>
                  <div className="evx-tools">
                    <div className="seg" role="radiogroup" aria-label="배치">
                      {(["large", "small"] as const).map((v) => (
                        <button key={v} type="button" className={size === v ? "on" : ""} aria-pressed={size === v}
                          onClick={() => onChange({ layout: { ...(content?.layout ?? {}), [f.id]: v } })}>{v === "large" ? "크게" : "나란히"}</button>
                      ))}
                    </div>
                    <button type="button" className="icon-btn" disabled={i === 0} onClick={() => move(f.id, -1)} aria-label="앞으로"><Icon name="up" /></button>
                    <button type="button" className="icon-btn" disabled={i === photos.length - 1} onClick={() => move(f.id, 1)} aria-label="뒤로"><Icon name="down" /></button>
                    <button type="button" className="icon-btn" onClick={() => onChange({ evidence: ev.filter((x) => x !== f.id) })} aria-label="문서에서 빼기" title="문서에서 빼기 (원본 자료는 그대로)"><Icon name="x" /></button>
                    <small className="hint">{ymd(f.recorded_at)}{f.is_result ? " · 결과물" : ""}{!shown.has(f.id) ? " · 기본 자리 4장 초과 — 위치를 고르면 들어가요" : ""}</small>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="evx-empty">문서에 넣은 사진이 없어요. 위 버튼으로 바로 올리거나, 위에서 사진 자료를 켜 주세요. 올린 사진은 <Link href={`/projects/${pid}`}>프로젝트</Link> 기록에도 남아요.</div>
      )}
    </div>
  );
}
