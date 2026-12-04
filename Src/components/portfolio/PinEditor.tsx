"use client";

// 표지 · 소개 장 · 마지막 장에 넣는 사진 (D144: '포트폴리오 어디든 사진')
//   담은 프로젝트의 사진 자료 중에서 고르거나 바로 올린다. profile.photos 에 { id, pid, caption, at, size } 로 저장.

import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import type { PhotoPin } from "@/lib/core/index.ts";
import { CoverImage } from "./CoverImage";
import type { FileInfo } from "./compose";
import { PhotoUpload } from "./PhotoUpload";
import { PIN_LABEL, type Purpose } from "./purpose";

type At = PhotoPin["at"];
const ATS: At[] = ["cover", "intro", "closing"];

interface Props {
  purpose: Purpose;
  pins: PhotoPin[];
  projects: { id: string; title: string }[];
  files: Record<string, FileInfo[]>;
  onChange: (pins: PhotoPin[]) => void;
  /** 올린 사진을 고정 목록에 더한다 (업로드가 끝난 뒤의 최신 목록 기준) */
  onUploaded: (pins: PhotoPin[]) => void;
}

export function PinEditor({ purpose, pins, projects, files, onChange, onUploaded }: Props) {
  const photos = projects.flatMap((p) => (files[p.id] ?? []).filter((f) => f.kind === "photo" && f.has_file).map((f) => ({ f, p })));
  const [pick, setPick] = useState("");
  const [at, setAt] = useState<At>("intro");
  const [upPid, setUpPid] = useState(projects[0]?.id ?? "");
  const find = (x: PhotoPin) => (files[x.pid] ?? []).find((f) => f.id === x.id);
  const label = PIN_LABEL[purpose];
  const set = (i: number, patch: Partial<PhotoPin>) => onChange(pins.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: number) => {
    const j = i + d; if (j < 0 || j >= pins.length) return;
    const n = [...pins]; [n[i], n[j]] = [n[j], n[i]]; onChange(n);
  };
  const add = () => {
    const hit = photos.find((x) => x.f.id === pick);
    if (!hit) return;
    // 표지 대표 이미지는 하나만: 새로 고르면 바꾼다
    const rest = at === "cover" ? pins.filter((x) => x.at !== "cover") : pins;
    onChange([...rest, { id: hit.f.id, pid: hit.p.id, caption: "", at, size: "large" }]);
    setPick("");
  };
  return (
    <div className="sec evx" style={{ borderTop: 0, paddingTop: 0 }}>
      <h4 className="sec-h">표지 · 소개 · 마지막 장에 넣을 사진</h4>
      <div className="g">담은 프로젝트의 사진에서 고르거나 바로 올려요. 프로젝트 쪽 안의 사진은 각 프로젝트 편집 화면에서 위치를 정해요.</div>
      <div className="pin-add">
        <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="넣을 사진">
          <option value="">{photos.length ? "사진 고르기" : "담은 프로젝트에 사진이 없어요"}</option>
          {projects.map((p) => {
            const list = photos.filter((x) => x.p.id === p.id);
            return list.length ? <optgroup key={p.id} label={p.title}>{list.map((x) => <option key={x.f.id} value={x.f.id}>{x.f.title}</option>)}</optgroup> : null;
          })}
        </select>
        <select value={at} onChange={(e) => setAt(e.target.value as At)} aria-label="넣을 곳">
          {ATS.map((a) => <option key={a} value={a}>{label[a]}</option>)}
        </select>
        <button type="button" className="btn sm primary" disabled={!pick} onClick={add}><Icon name="plus" />넣기</button>
      </div>
      {projects.length > 0 && (
        <div className="pin-add">
          <select value={upPid} onChange={(e) => setUpPid(e.target.value)} aria-label="사진을 남길 프로젝트">
            {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
          <PhotoUpload projectId={upPid} label={`올려서 '${label[at]}'에 넣기`}
            onUploaded={(ids) => onUploaded(ids.map((id) => ({ id, pid: upPid, caption: "", at, size: "large" as const })))} />
        </div>
      )}
      {pins.length > 0 && (
        <ul className="evx-list">
          {pins.map((x, i) => {
            const f = find(x);
            return (
              <li key={x.id + x.at} className="evx-item">
                <span className="evx-thumb">{f ? <CoverImage recordId={x.id} alt={f.title} /> : <Icon name="image" />}</span>
                <div className="evx-body">
                  <b title={f?.title}>{f?.title ?? "불러오는 중이거나 지워진 사진"}</b>
                  <input value={x.caption} maxLength={80} placeholder="캡션" aria-label="캡션" onChange={(e) => set(i, { caption: e.target.value })} />
                  <select className="evx-place" value={x.at} aria-label="넣을 곳"
                    onChange={(e) => { const a = e.target.value as At; onChange(pins.map((y, j) => (j === i ? { ...y, at: a } : a === "cover" && y.at === "cover" ? { ...y, at: "intro" as At } : y))); }}>
                    {ATS.map((a) => <option key={a} value={a}>위치: {label[a]}</option>)}
                  </select>
                  <div className="evx-tools">
                    {x.at !== "cover" && (
                      <div className="seg" role="radiogroup" aria-label="배치">
                        {(["large", "small"] as const).map((v) => <button key={v} type="button" className={x.size === v ? "on" : ""} aria-pressed={x.size === v} onClick={() => set(i, { size: v })}>{v === "large" ? "크게" : "나란히"}</button>)}
                      </div>
                    )}
                    <button type="button" className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label="앞으로"><Icon name="up" /></button>
                    <button type="button" className="icon-btn" disabled={i === pins.length - 1} onClick={() => move(i, 1)} aria-label="뒤로"><Icon name="down" /></button>
                    <button type="button" className="icon-btn" onClick={() => onChange(pins.filter((_, j) => j !== i))} aria-label="빼기"><Icon name="x" /></button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
