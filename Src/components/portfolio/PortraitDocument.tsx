"use client";

// 포트폴리오 문서 — A4 세로(210×297mm) 고정 쪽 (D144, D015 의 가로 문서를 대신한다)
//
// 디자인: 프로토타입 pfSheet(.pf-left 패널 · 점선 구분 · 대각선 · .pf-hello/.pf-slogan/.pf-essay/.pf-callout)를 세로로 다시 짰다.
//   쪽 = 왼쪽 사이드 패널(그 장의 정보) + 오른쪽 한 단 본문. 표지는 유형별 고유 배치.
// 방식(D015 와 같음): 본문을 블록으로 만든다 → 화면 밖에서 인쇄와 같은 mm 폭으로 높이를 잰다 → 쪽에 순서대로 채운다.
//   같은 배치를 미리보기(축소)와 인쇄 사본(#rc-print)이 함께 쓴다 → 미리보기 쪽 = PDF 쪽.
// 모든 글·숫자·사진은 학생 기록과 편집 내용에서 온다. 비어 있는 칸은 문서에서 빠진다.
//
// 거캠용     : 표지(학기·제목·대표 이미지·한 줄) → 한 학기 돌아보기 → 프로젝트별 6단계(배경→역할→과정→시행착오→결과물→성찰, 사진 사이사이) → 학기 회고
// 사회진출용 : 자기소개 표지(프로필·핵심 역량·대표 프로젝트) → 강점과 역량(역량→활동→증빙) → 대표 사례(한눈에·대표 이미지·문제·역할·기여·성과) → 역량 종합·앞으로의 방향

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { period, type PortfolioSource, type ProfileDraft } from "@/lib/core/index.ts";
import { kindLabel, ymd } from "@/components/projects/format";
import { DETAILED_SECTIONS, SIMPLE_SECTIONS, keysFor, type ContentMap, type FileInfo, type ProjectContent, type SecKey, type Variant } from "./compose";
import { CoverImage } from "./CoverImage";
import { paginate, type Page } from "./paginate";
import { PrintPortal } from "./PrintPortal";
import {
  CAREER_KEYS, GCAM_STAGES, PURPOSE_INFO, PURPOSE_LABEL, competencies, figRows, figuresOf, purposeOf, repeatedTags, semesterOf,
  type Fig, type Purpose,
} from "./purpose";

export interface DocProps {
  name: string;
  profile: ProfileDraft;
  order: string[];
  sources: Record<string, PortfolioSource>;
  files: Record<string, FileInfo[]>;
  content: ContentMap;
  variant: Variant;
}

// ───── 쪽 치수 (portfolio-portrait.css 와 같은 값, mm)
const PAGE_H = 297, BODY_T = 20, BODY_B = 20;
const BODY_H = PAGE_H - BODY_T - BODY_B; // 257mm
const PAGE_W_PX = 793.7; // 210mm @96dpi

interface B { id: string; node: React.ReactNode; flow?: boolean; keep?: boolean }
interface Sec { key: string; cover?: React.ReactNode; panel?: React.ReactNode; cont?: React.ReactNode; blocks: B[] }

const pad = (n: number) => String(n).padStart(2, "0");
/** 중복 없는 목록 (같은 이름의 태그·키워드가 둘 이상이면 React key 가 겹친다) */
const uniq = (xs: string[]) => [...new Set(xs)];
const BASE_LABEL = Object.fromEntries([...SIMPLE_SECTIONS, ...DETAILED_SECTIONS].map((s) => [s.key, s.label])) as Record<SecKey, string>;
const labelOf = (p: Purpose, k: SecKey) => PURPOSE_LABEL[p][k]?.label ?? BASE_LABEL[k];
const sentences = (t: string) => (t.match(/[^.!?。\n]+[.!?。]?/g) ?? []).map((s) => s.trim()).filter(Boolean);
const firstSentences = (t: string | undefined, n = 1) => sentences(t ?? "").slice(0, n).join(" ");
const clip = (t: string, n: number) => (t.length > n ? t.slice(0, n).trimEnd() + "…" : t);
const paras = (t: string) => t.split(/\n{2,}/).map((p) => p.split("\n").map((x) => x.trim()).filter(Boolean).join(" ")).filter(Boolean);
const lines = (t: string | undefined) => (t ?? "").split("\n").map((x) => x.trim()).filter(Boolean);
/** 긴 문단은 문장 경계에서 잘라 여러 블록으로 (쪽 넘김이 문장 사이에서 일어나게) */
function chunks(t: string, max: number): string[] {
  const out: string[] = [];
  for (const p of paras(t)) {
    if (p.length <= max) { out.push(p); continue; }
    let cur = "";
    for (const s of sentences(p)) {
      if (cur && (cur + " " + s).length > max) { out.push(cur); cur = s; } else cur = cur ? cur + " " + s : s;
    }
    if (cur) out.push(cur);
  }
  return out;
}
function stageOf(f: FileInfo, p: PortfolioSource): string {
  if (!p.start_date || !f.recorded_at) return "";
  const s = Date.parse(p.start_date), e = Date.parse(p.end_date ?? f.recorded_at), d = Date.parse(f.recorded_at);
  if (!(e > s)) return "";
  const r = (d - s) / (e - s);
  return r < 0.34 ? "초기" : r < 0.67 ? "중반" : "마무리";
}
const chosenFiles = (c: ProjectContent | undefined, files: FileInfo[]) =>
  (c?.evidence ?? []).map((id) => files.find((f) => f.id === id)).filter((f): f is FileInfo => !!f);
const spanOf = (ps: PortfolioSource[]) => {
  const s = ps.map((p) => p.start_date).filter(Boolean).sort() as string[];
  const e = ps.map((p) => p.end_date ?? p.start_date).filter(Boolean).sort() as string[];
  return s.length ? `${s[0].slice(0, 7).replace("-", ".")} – ${(e[e.length - 1] ?? "").slice(0, 7).replace("-", ".")}` : "";
};

// ───── 블록

/** 제목 + 문단. 긴 글은 문장 경계에서 여러 블록 (이어지는 블록은 제목 없이) */
function textBlocks(id: string, title: string, text: string, o: { cls?: string; flow?: boolean; max?: number } = {}): B[] {
  return chunks(text, o.max ?? 260).map((c, i) => ({
    id: `${id}-${i}`, flow: o.flow,
    node: <div className={"pd-item" + (o.cls ? " " + o.cls : "") + (i ? " cont" : "")}>{i === 0 && title && <h4>{title}</h4>}<p>{c}</p></div>,
  }));
}
function figBlocks(id: string, figs: Fig[], p: PortfolioSource, flow = false): B[] {
  return figRows(figs).map((row, i) => ({
    id: `${id}-${i}`, flow,
    node: (
      <div className={"pd-figs n" + row.length}>
        {row.map((g) => (
          <figure key={g.file.id} className={"pd-fig " + g.size}>
            <div className="pd-img"><CoverImage recordId={g.file.id} alt={g.caption || g.file.title} /></div>
            <figcaption>
              <b>{g.caption || g.file.title}</b>
              <span>{[g.caption ? g.file.title : "", ymd(g.file.recorded_at), stageOf(g.file, p) && `${stageOf(g.file, p)} 단계`, g.file.is_result ? "결과물" : ""].filter(Boolean).join(" · ")}</span>
            </figcaption>
          </figure>
        ))}
      </div>
    ),
  }));
}
const heading = (id: string, no: string, title: string, en: string, flow = false): B => ({
  id, flow, keep: true, node: <div className="pd-stage"><span>{no}</span><b>{title}</b><i>{en}</i></div>,
});
const chapter = (id: string, no: string, title: string, sub?: string): B => ({
  id, keep: true, node: <header className="pd-chapter"><span>{no}</span><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div></header>,
});
const contPanel = (kicker: string, title: string) => (
  <div className="pd-pl cont"><i className="pd-diag" /><div className="pd-kicker">{kicker}</div><div className="pd-ctitle">{title}</div><small>이어서</small></div>
);

/** 표지·소개·마지막 장에 고정한 사진 (profile.photos). 자료가 지워졌으면 뺀다 */
function pinFigs(d: DocProps, at: "cover" | "intro" | "closing"): Fig[] {
  return (d.profile.photos ?? []).filter((x) => x.at === at).flatMap((x) => {
    const f = (d.files[x.pid] ?? []).find((y) => y.id === x.id && y.kind === "photo" && y.has_file);
    return f ? [{ file: f, caption: (x.caption ?? "").trim(), size: x.size ?? "large", stage: "process" as const, at }] : [];
  });
}
const srcOf = (d: DocProps, pid: string) => d.sources[pid];

// ───── 문서 구성

function buildSections(d: DocProps): Sec[] {
  const purpose = purposeOf(d.variant);
  return purpose === "gcam" ? gcamSections(d) : careerSections(d);
}

function gcamSections(d: DocProps): Sec[] {
  const { name, profile, content, files } = d;
  const ps = d.order.map((id) => d.sources[id]).filter(Boolean);
  const semester = profile.semester?.trim() || semesterOf(ps);
  const title = profile.title?.trim() || "포트폴리오";
  const skills = uniq(profile.skills.split(",").map((x) => x.trim()).filter(Boolean));
  const topics = skills.length ? skills : repeatedTags(ps, 1).slice(0, 8).map(([t]) => t);
  // 표지 이미지: 표지에 고정한 사진 → 첫 프로젝트의 대표 이미지
  const coverPin = (d.profile.photos ?? []).find((x) => x.at === "cover" && pinFigs(d, "cover").some((g) => g.file.id === x.id));
  const heroP = coverPin ? srcOf(d, coverPin.pid) : ps.find((p) => figuresOf(content[p.id], files[p.id] ?? [], "gcam").hero);
  const hero = coverPin ? pinFigs(d, "cover")[0] : heroP ? figuresOf(content[heroP.id], files[heroP.id] ?? [], "gcam").hero : null;
  const recTotal = ps.reduce((n, p) => n + (files[p.id]?.length ?? p.records.length), 0);
  const secs: Sec[] = [];

  // 1. 표지
  secs.push({
    key: "cover", blocks: [],
    cover: (
      <div className="pd-cover gcam">
        <aside className="pd-cv-side">
          <div className="pd-cv-brand">RE:Cord</div>
          <div className="pd-cv-sem">{semester ? semester.split(" ").map((w, i) => <span key={i}>{w}</span>) : <span>SEMESTER</span>}</div>
          <i className="pd-cv-line" />
          <div className="pd-cv-en">PORTFOLIO</div>
        </aside>
        <main className="pd-cv-main">
          <div className="pd-kicker">{semester || "PORTFOLIO"}</div>
          <h1>{title}</h1>
          <div className="pd-cv-name">{name}{profile.education && <small>{profile.education}</small>}</div>
          {profile.slogan && <p className="pd-cv-quote">{profile.slogan}</p>}
          {hero && heroP ? (
            <figure className="pd-cv-fig"><div className="pd-img"><CoverImage recordId={hero.file.id} alt={hero.caption || hero.file.title} /></div><figcaption>{hero.caption || `${heroP.title} · ${hero.file.title}`}</figcaption></figure>
          ) : <div className="pd-cv-fig empty" aria-hidden="true" />}
          <ol className="pd-cv-list">{ps.slice(0, 6).map((p, i) => <li key={p.id}><span>{pad(i + 1)}</span><b>{p.title}</b><small>{period(p)}</small></li>)}</ol>
        </main>
      </div>
    ),
  });

  // 2. 한 학기 돌아보기
  {
    const blocks: B[] = [chapter("ov-h", "01", "한 학기 돌아보기", "참여한 랩 · 교과 · 프로젝트와 주요 학습 주제")];
    if (profile.motivation.trim()) blocks.push(...textBlocks("ov-me", "한 학기 활동 소개", profile.motivation, { cls: "essay" }));
    blocks.push({ id: "ov-list-h", keep: true, node: <h3 className="pd-h3">참여한 랩 · 교과 · 프로젝트</h3> });
    ps.forEach((p, i) => {
      const c = content[p.id] ?? {};
      const lead = firstSentences(c.d_problem) || p.topic || "";
      blocks.push({
        id: "ov-p-" + p.id,
        node: <div className="pd-row"><span className="no">{pad(i + 1)}</span><div><b>{p.title}</b><small>{period(p)}{p.topic ? ` · ${p.topic}` : ""}</small>{lead && <p>{clip(lead, 150)}</p>}</div></div>,
      });
    });
    if (topics.length) blocks.push({ id: "ov-topics", node: <div className="pd-item"><h4>주요 학습 주제</h4><div className="pd-chips">{topics.map((t) => <i key={t}>{t}</i>)}</div></div> });
    blocks.push(...figBlocks("ov-pin", pinFigs(d, "intro"), ps[0]));
    const panel = (
      <div className="pd-pl"><i className="pd-diag" />
        <div className="pd-kicker">SEMESTER REVIEW</div>
        <div className="pd-ptitle">한 학기<br />돌아보기</div>
        {semester && <small>{semester}</small>}
        <div className="pd-stats"><div><b>{ps.length}</b><span>활동</span></div><div><b>{recTotal}</b><span>기록 자료</span></div></div>
        {spanOf(ps) && <div className="pd-meta"><b>ACTIVITY PERIOD</b><span>{spanOf(ps)}</span></div>}
        <div className="pd-meta"><b>STUDENT</b><span>{name}</span></div>
      </div>
    );
    secs.push({ key: "overview", panel, cont: contPanel("SEMESTER REVIEW", "한 학기 돌아보기"), blocks });
  }

  // 3. 프로젝트별 활동 (시간 흐름 6단계 + 사진)
  ps.forEach((p, i) => {
    const c = content[p.id] ?? {};
    const f = files[p.id] ?? [];
    const { hero: pHero, figs } = figuresOf(c, f, "gcam");
    const sid = "case-" + p.id;
    const txt = (k: SecKey) => (c[k] ?? "").trim();
    const blocks: B[] = [];
    if (c.intro?.trim() || p.topic) blocks.push({ id: sid + "-lead", node: <p className="pd-lead">{c.intro?.trim() || p.topic}</p> });
    // 사진 자리: 학생이 고른 칸 다음(at) → 없으면 기본(과정 사진은 과정 단계, 결과물은 결과물 단계)
    const at = (v: string) => figs.filter((g) => g.at === v);
    blocks.push(...figBlocks(`${sid}-top`, at("top"), p));
    for (const st of GCAM_STAGES) {
      const items = st.keys.flatMap((k) => [
        ...(txt(k) ? textBlocks(`${sid}-${k}`, labelOf("gcam", k), txt(k), { flow: true }) : []),
        ...figBlocks(`${sid}-at-${k}`, at(k), p, true),
      ]);
      const pics = st.figs ? figBlocks(`${sid}-${st.figs}`, figs.filter((g) => !g.at && g.stage === st.figs), p, true) : [];
      if (!items.length && !pics.length) continue;
      blocks.push(heading(`${sid}-st${st.no}`, st.no, st.title, st.en, true), ...items, ...pics);
    }
    blocks.push(...figBlocks(`${sid}-end`, [...at("end"), ...at("side")], p));
    const docs = chosenFiles(c, f).filter((x) => !(x.kind === "photo" && x.has_file));
    if (docs.length) blocks.push({
      id: sid + "-docs",
      node: <div className="pd-item"><h4>함께 남긴 증빙 자료</h4><ul className="pd-docs">{docs.map((x) => <li key={x.id}><em>{kindLabel(x.kind)}</em><b>{x.title}</b><small>{ymd(x.recorded_at)}{x.url ? ` · ${x.url}` : ""}</small></li>)}</ul></div>,
    });
    const tl = [...f].sort((a, b) => a.recorded_at.localeCompare(b.recorded_at));
    const panel = (
      <div className="pd-pl"><i className="pd-diag" />
        <div className="pd-kicker">ACTIVITY {pad(i + 1)}</div>
        <div className="pd-ptitle">{clip(p.title, 34)}</div>
        <small>{period(p)}{p.topic ? ` · ${clip(p.topic, 30)}` : ""}</small>
        {pHero && <div className="pd-pimg"><CoverImage recordId={pHero.file.id} alt={pHero.file.title} /></div>}
        {tl.length > 0 && (
          <div className="pd-tl"><b>활동 기록 · 시간 순서</b>
            <ol>{tl.slice(0, pHero ? 6 : 9).map((t) => <li key={t.id}><time>{ymd(t.recorded_at).slice(2)}</time><span>{clip(t.title, 22)}</span></li>)}</ol>
            {tl.length > (pHero ? 6 : 9) && <small>외 {tl.length - (pHero ? 6 : 9)}개 기록</small>}
          </div>
        )}
        {p.tags.length > 0 && <div className="pd-tags">{uniq(p.tags).slice(0, 6).map((t) => <i key={t}>{t}</i>)}</div>}
      </div>
    );
    secs.push({ key: sid, panel, cont: contPanel(`ACTIVITY ${pad(i + 1)}`, p.title), blocks });
  });

  // 4. 학기 전체 회고
  {
    const blocks: B[] = [chapter("rf-h", "03", "학기 전체 회고", "새롭게 배운 것 · 성장 · 기억에 남는 활동 · 앞으로")];
    const learns = ps.map((p) => ({ p, t: firstSentences(content[p.id]?.d_learning, 2) })).filter((x) => x.t);
    if (learns.length) blocks.push({ id: "rf-learn-h", keep: true, node: <h3 className="pd-h3">새롭게 배우게 된 것</h3> },
      ...learns.map(({ p, t }) => ({ id: "rf-l-" + p.id, node: <div className="pd-quote"><b>{p.title}</b><p>{t}</p></div> })));
    if (profile.growth?.trim()) blocks.push(...textBlocks("rf-growth", "성장했다고 느끼는 부분", profile.growth, { cls: "essay" }));
    if (profile.memorable?.trim()) blocks.push(...textBlocks("rf-mem", "기억에 남는 활동", profile.memorable, { cls: "essay" }));
    if (profile.aspiration.trim()) blocks.push(...textBlocks("rf-asp", "앞으로 발전시키고 싶은 부분", profile.aspiration, { cls: "essay" }));
    else {
      const nexts = ps.map((p) => ({ p, t: firstSentences(content[p.id]?.d_next) })).filter((x) => x.t);
      if (nexts.length) blocks.push({ id: "rf-next", node: <div className="pd-item"><h4>앞으로 발전시키고 싶은 부분</h4><ul className="pd-ul">{nexts.map(({ p, t }) => <li key={p.id}><b>{p.title}</b> — {t}</li>)}</ul></div> });
    }
    blocks.push(...figBlocks("rf-pin", pinFigs(d, "closing"), ps[0]));
    if (blocks.length > 1) {
      const panel = (
        <div className="pd-pl"><i className="pd-diag" />
          <div className="pd-kicker">REFLECTION</div>
          <div className="pd-ptitle">학기 전체<br />회고</div>
          {semester && <small>{semester}</small>}
          {topics.length > 0 && <div className="pd-tags">{topics.slice(0, 8).map((t) => <i key={t}>{t}</i>)}</div>}
          <div className="pd-meta"><b>STUDENT</b><span>{name}</span></div>
        </div>
      );
      secs.push({ key: "reflection", panel, cont: contPanel("REFLECTION", "학기 전체 회고"), blocks });
    }
  }
  return secs;
}

function careerSections(d: DocProps): Sec[] {
  const { name, profile, content, files } = d;
  const ps = d.order.map((id) => d.sources[id]).filter(Boolean);
  const skills = uniq(profile.skills.split(",").map((x) => x.trim()).filter(Boolean));
  const comps = competencies(ps, content, skills);
  const caseNo = (pid: string) => pad(ps.findIndex((p) => p.id === pid) + 1);
  const title = (pid: string) => d.sources[pid]?.title ?? "";
  const featured = ps.find((p) => content[p.id]?.featured) ?? ps[0];
  const fHero = pinFigs(d, "cover")[0] ?? (featured ? figuresOf(content[featured.id], files[featured.id] ?? [], "career").hero : null);
  const secs: Sec[] = [];

  // 1. 자기소개 표지 (프로토타입 pfSheet 1쪽: 왼쪽 프로필 · 오른쪽 역량·대표 프로젝트)
  secs.push({
    key: "cover", blocks: [],
    cover: (
      <div className="pd-cover career">
        <aside className="pd-cv-side">
          <i className="pd-diag" />
          <div className="pf-label">Portfolio</div>
          <div className="pf-avatar"><span>{name.charAt(0)}</span></div>
          <div className="pf-hello">안녕하세요<br />{profile.slogan || "프로젝트로 배우는 학생"}<br /><em>{name}</em>입니다</div>
          <div className="pd-cv-contact">
            <b>{name}</b>
            {profile.education && <span>{profile.education}</span>}
            {profile.link && <span>{profile.link}</span>}
          </div>
        </aside>
        <main className="pd-cv-main">
          {profile.field?.trim() && <section><div className="pd-kicker">INTEREST · DIRECTION</div><p className="pd-cv-field">{profile.field}</p></section>}
          {comps.length > 0 && (
            <section><div className="pd-kicker">CORE COMPETENCIES</div>
              {comps.length ? (
                <ul className="pd-cv-comps">{comps.slice(0, 5).map((c) => <li key={c.name}><b>{c.name}</b><span>{c.pids.map((pid) => `CASE ${caseNo(pid)}`).join(" · ")}</span></li>)}</ul>
              ) : null}
            </section>
          )}
          {featured && (
            <section className="pd-cv-feat"><div className="pd-kicker">FEATURED PROJECT · 대표 프로젝트</div>
              {fHero && <div className="pd-img"><CoverImage recordId={fHero.file.id} alt={fHero.file.title} /></div>}
              <b>{featured.title}</b>
              <small>{period(featured)}</small>
              {(content[featured.id]?.intro || featured.topic) && <p>{clip(content[featured.id]?.intro || featured.topic || "", 140)}</p>}
            </section>
          )}
          <section><div className="pd-kicker">CASES</div>
            <ol className="pd-cv-list">{ps.slice(0, 6).map((p, i) => <li key={p.id}><span>{pad(i + 1)}</span><b>{p.title}</b><small>{period(p)}</small></li>)}</ol>
          </section>
        </main>
      </div>
    ),
  });

  // 2. 나의 강점과 역량
  {
    const blocks: B[] = [chapter("st-h", "01", "나의 강점과 역량", "실제 프로젝트 경험에서 확인된 역량")];
    if (profile.motivation.trim()) blocks.push(...textBlocks("st-me", "나의 소개", profile.motivation, { cls: "essay" }));
    if (comps.length) {
      blocks.push({ id: "st-c-h", keep: true, node: <h3 className="pd-h3">핵심 역량 <small>역량 → 관련 활동 → 증빙 프로젝트</small></h3> });
      comps.forEach((c, i) => blocks.push({
        id: "st-c-" + i,
        node: (
          <div className="pd-comp">
            <b>{c.name}</b>
            <div>{c.activity ? <p>{c.activity}</p> : <p className="muted">역할 글을 쓰면 여기에 관련 활동이 들어가요.</p>}
              <small>증빙 · {c.pids.map((pid) => `CASE ${caseNo(pid)} ${title(pid)}`).join(", ")}</small></div>
          </div>
        ),
      }));
    }
    // 기록 태그로 확인되는 키워드만 (근거 없는 역량 주장 금지, D144)
    const proven = skills.filter((t) => ps.some((p) => p.tags.includes(t)));
    if (proven.length) blocks.push({ id: "st-skills", node: <div className="pd-item"><h4>활용한 방법 · 도구 · 키워드</h4><div className="pd-chips">{proven.map((t) => <i key={t}>{t}</i>)}</div></div> });
    if (ps[0]) blocks.push(...figBlocks("st-pin", pinFigs(d, "intro"), ps[0]));
    const panel = (
      <div className="pd-pl"><i className="pd-diag" />
        <div className="pd-kicker">STRENGTHS</div>
        <div className="pd-ptitle">나의 강점과<br />역량</div>
        {profile.field?.trim() && <div className="pd-meta"><b>INTEREST</b><span>{clip(profile.field, 90)}</span></div>}
        {profile.education && <div className="pd-meta"><b>EDUCATION</b><span>{profile.education}</span></div>}
        {lines(profile.awards).length > 0 && <div className="pd-meta"><b>AWARDS · CERTIFICATES</b>{lines(profile.awards).slice(0, 6).map((a) => <span key={a}>{a}</span>)}</div>}
        <div className="pd-meta"><b>CASES</b><span>프로젝트 {ps.length}개</span></div>
      </div>
    );
    secs.push({ key: "strengths", panel, cont: contPanel("STRENGTHS", "나의 강점과 역량"), blocks });
  }

  // 3. 대표 프로젝트 사례
  ps.forEach((p, i) => {
    const c = content[p.id] ?? {};
    const f = files[p.id] ?? [];
    const { hero, figs } = figuresOf(c, f, "career");
    const sid = "case-" + p.id;
    const txt = (k: SecKey) => (c[k] ?? "").trim();
    const blocks: B[] = [];
    if (txt("intro")) blocks.push({ id: sid + "-call", node: <div className="pf-callout"><b>한눈에</b>{txt("intro")}</div> });
    if (hero) blocks.push(...figBlocks(sid + "-hero", [hero], p));
    if (hero && p.tags.length) blocks.push({ id: sid + "-shows", node: <p className="pd-shows"><b>이 사례에서 확인된 역량</b>{uniq(p.tags).slice(0, 4).join(" · ")}</p> });
    // 사진 자리: 학생이 고른 칸 다음(at) · 첫머리(top) · 마지막(end). 기본 자리는 사이드 패널 3장까지(사진만 다음 쪽으로 넘어가 빈 쪽이 생기지 않게), 넘는 것은 본문 끝
    const at = (v: string) => figs.filter((g) => g.at === v);
    blocks.push(...figBlocks(sid + "-top", at("top"), p));
    for (const k of CAREER_KEYS) {
      if (txt(k)) blocks.push(...textBlocks(`${sid}-${k}`, labelOf("career", k), txt(k), { cls: "essay" + (k === "result" ? " result" : "") }));
      blocks.push(...figBlocks(`${sid}-at-${k}`, at(k), p));
    }
    const dflt = figs.filter((g) => !g.at || g.at === "side");
    const sideFigs = dflt.slice(0, 3), restFigs = [...dflt.slice(3), ...at("end")];
    if (restFigs.length) blocks.push({ id: sid + "-ev-h", keep: true, node: <h3 className="pd-h3">증빙 자료</h3> }, ...figBlocks(sid + "-ev", restFigs, p));
    const docs = chosenFiles(c, f).filter((x) => !(x.kind === "photo" && x.has_file));
    const role = firstSentences(c.role);
    const panel = (
      <div className="pd-pl"><i className="pd-diag" />
        <div className="pd-kicker">CASE {pad(i + 1)}{c.featured && <em>대표</em>}</div>
        <div className="pf-slogan">{clip(p.title, 40)}<small>{period(p)}{p.topic ? ` · ${clip(p.topic, 30)}` : ""}</small></div>
        {role && <div className="pd-meta"><b>ROLE</b><span>{clip(role, 110)}</span></div>}
        {p.tags.length > 0 && <div className="pd-meta"><b>COMPETENCIES</b><div className="pf-tags">{uniq(p.tags).slice(0, 6).map((t) => <i key={t}>{t}</i>)}</div></div>}
        {sideFigs.length > 0 && (
          <div className="pd-sfigs"><b>EVIDENCE · 증빙 사진</b>
            {sideFigs.map((g) => <figure key={g.file.id}><div className="pd-img"><CoverImage recordId={g.file.id} alt={g.caption || g.file.title} /></div><figcaption>{clip(g.caption || g.file.title, 40)}<span>{ymd(g.file.recorded_at)}</span></figcaption></figure>)}
          </div>
        )}
        {docs.length > 0 && (
          <div className="pf-recs"><b>{sideFigs.length ? "그 밖의 증빙" : "EVIDENCE · 증빙"}</b>
            <ul>{docs.slice(0, 4).map((x) => <li key={x.id}>{clip(x.title, 28)}</li>)}</ul>
          </div>
        )}
      </div>
    );
    secs.push({ key: sid, panel, cont: contPanel(`CASE ${pad(i + 1)}`, p.title), blocks });
  });

  // 4·5. 역량 종합 · 앞으로의 방향
  {
    // 장 번호: 01 강점 · 02 사례(CASE) · 03 역량 종합 · 04 앞으로의 방향
    const blocks: B[] = [chapter("sum-h", "03", "역량 종합", "여러 프로젝트에서 반복적으로 드러난 강점")];
    const rep = repeatedTags(ps).slice(0, 8);
    if (rep.length) blocks.push({
      id: "sum-matrix",
      node: (
        <div className="pd-item"><h4>프로젝트에 걸쳐 반복된 역량</h4>
          <table className="pd-matrix"><thead><tr><th>역량 키워드</th>{ps.map((p, i) => <th key={p.id}>{pad(i + 1)}</th>)}</tr></thead>
            <tbody>{rep.map(([t, ids]) => <tr key={t}><td>{t}</td>{ps.map((p) => <td key={p.id} className="dot">{ids.includes(p.id) ? "●" : ""}</td>)}</tr>)}</tbody></table>
          <p className="pd-note">프로젝트 기록에서 찾은 키워드 · 번호는 사례 번호</p>
        </div>
      ),
    });
    const outs = ps.map((p) => ({ p, t: firstSentences(content[p.id]?.result) })).filter((x) => x.t);
    if (outs.length) blocks.push({ id: "sum-out-h", keep: true, node: <h3 className="pd-h3">사례별 핵심 성과</h3> },
      ...outs.map(({ p, t }) => ({ id: "sum-o-" + p.id, node: <div className="pd-row"><span className="no">{caseNo(p.id)}</span><div><b>{p.title}</b><p>{t}</p></div></div> })));
    if (ps[0]) blocks.push(...figBlocks("sum-pin", pinFigs(d, "closing"), ps[0]));
    if (profile.aspiration.trim()) blocks.push(chapter("fut-h", "04", "앞으로의 방향", "도전하고 싶은 분야 · 발전시키고 싶은 역량"), ...textBlocks("fut", "", profile.aspiration, { cls: "essay" }));
    if (blocks.length > 1) {
      const panel = (
        <div className="pd-pl"><i className="pd-diag" />
          <div className="pd-kicker">SUMMARY</div>
          <div className="pd-ptitle">역량 종합 ·<br />앞으로의 방향</div>
          {comps.length > 0 && <div className="pd-meta"><b>CORE</b>{comps.slice(0, 5).map((c) => <span key={c.name}>{c.name}</span>)}</div>}
          {profile.link && <div className="pd-meta"><b>LINK</b><span>{profile.link}</span></div>}
          <div className="pd-meta"><b>NAME</b><span>{name}</span></div>
        </div>
      );
      secs.push({ key: "summary", panel, cont: contPanel("SUMMARY", "역량 종합"), blocks });
    }
  }
  return secs;
}

// ───── 컴포넌트

export function PortraitDocument(props: DocProps & { onPages?: (total: number) => void; print?: boolean }) {
  const { onPages, print = true } = props;
  const purpose = purposeOf(props.variant);
  const meas = useRef<HTMLDivElement>(null);
  const mm = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<Page[] | null>(null);
  const [zoom, setZoom] = useState(1);
  const sig = useRef("");

  const secs = buildSections(props);
  const blocks = secs.flatMap((s) => s.blocks);

  useLayoutEffect(() => {
    if (!meas.current || !mm.current) return;
    const run = () => {
      // 글꼴 로딩(document.fonts.ready) 뒤에 부를 때는 미리보기가 이미 닫혔을 수 있다
      if (!meas.current || !mm.current) return;
      const px = mm.current.getBoundingClientRect().width / 100;
      const heights = new Map<string, number>();
      meas.current.querySelectorAll<HTMLElement>("[data-bid]").forEach((el) => heights.set(el.dataset.bid!, el.getBoundingClientRect().height));
      const next = paginate(secs, (id) => heights.get(id) ?? 0, BODY_H * px);
      const key = JSON.stringify(next);
      if (key !== sig.current) { sig.current = key; setPages(next); onPages?.(next.length); }
    };
    run();
    const ro = new ResizeObserver(run);
    meas.current.querySelectorAll("[data-bid]").forEach((el) => ro.observe(el));
    document.fonts?.ready.then(run);
    return () => ro.disconnect();
  });

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const fit = () => setZoom(Math.min(1, (el.clientWidth - 24) / PAGE_W_PX));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const byId = new Map(blocks.map((b) => [b.id, b]));
  const secOf = new Map(secs.map((s) => [s.key, s]));
  const blk = (id: string) => { const b = byId.get(id); return <div className={"pd-b" + (b?.flow ? " flow" : "")} key={id}>{b?.node}</div>; };
  const render = (list: Page[]) => list.map((p, i) => {
    const s = secOf.get(p.section);
    return (
      <section key={i} className={"pd-page" + (p.cover ? " cover" : "")}>
        {p.cover ? s?.cover : (
          <>
            <aside className="pd-side">{p.first ? s?.panel : s?.cont}</aside>
            <main className="pd-body">{p.ids.map(blk)}</main>
          </>
        )}
        <span className="pd-brand">RE:Cord · {props.name}{p.cover ? "" : ` · ${i + 1} / ${list.length}`}</span>
      </section>
    );
  });

  const cls = "pd-doc " + purpose;
  return (
    <div className="pd-wrap">
      {/* 측정 영역: 화면 밖, 인쇄와 같은 본문 폭(mm) */}
      <div className={cls + " pd-measure"} ref={meas} aria-hidden="true">
        <div ref={mm} style={{ width: "100mm", height: 0 }} />
        <div className="pd-meas-body">{blocks.map((b) => <div className={"pd-b" + (b.flow ? " flow" : "")} data-bid={b.id} key={b.id}>{b.node}</div>)}</div>
      </div>
      <div className="pd-scroll" ref={scroller}>
        {pages ? <div className={cls + " pd-pages"} style={{ zoom }}>{render(pages)}</div> : <div className="pd-wait">쪽을 나누고 있어요…</div>}
      </div>
      {print && pages && <PrintPortal page="portrait"><div className={cls + " pd-pages"}>{render(pages)}</div></PrintPortal>}
    </div>
  );
}

/** 문서에서 빠지는 빈 항목 (미리보기의 "인쇄 전 확인") */
export function emptyItems(d: Pick<DocProps, "order" | "sources" | "content" | "variant" | "profile">): string[] {
  const purpose = purposeOf(d.variant);
  const out: string[] = [];
  if (!d.profile.motivation.trim()) out.push(purpose === "gcam" ? "한 학기 활동 소개 (표지·소개 편집)" : "나의 소개 (표지·소개 편집)");
  if (!d.profile.slogan.trim()) out.push(purpose === "gcam" ? "학기를 대표하는 한 줄 소개 (표지)" : "나를 나타내는 한 줄 소개 (표지)");
  for (const id of d.order) {
    const p = d.sources[id];
    if (!p) continue;
    const miss = keysFor(d.variant).filter((k) => k !== "intro" && !(d.content[id]?.[k] ?? "").trim()).map((k) => labelOf(purpose, k));
    if (miss.length) out.push(`${p.title}: ${miss.join(", ")}`);
  }
  return out;
}

export { PURPOSE_INFO };
