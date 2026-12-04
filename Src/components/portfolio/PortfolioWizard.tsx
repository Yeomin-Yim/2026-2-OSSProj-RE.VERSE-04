"use client";

// 포트폴리오 만들기 3단계 (프로토타입 #/portfolio/1~3)
//   1 유형 선택: 거캠용 · 사회진출용 포트폴리오 (A4 세로, D144) / 학교생활기록부 대체서식
//   2 경험 선택: 내 프로젝트(Supabase)와 기록 확인 7항목
//   3 초안 편집: 왼쪽 문서 구성 · 가운데 편집 · 오른쪽 문장 다듬기·증빙·참고 기록 / 대체서식 표 · 미리보기 · 인쇄
//
// 자동 초안 (결정 D005·D006): 학생이 빈 칸이 아니라 채워진 초안을 먼저 본다.
//   새로 담은 프로젝트마다 기존 AI 초안(draftProject, 근거 문장 검증)을 받고, 항목별로 [AI 초안 → 개요 → 기록 원문 발췌] 순서로 채운다.
//   항목마다 출처 배지를 보여 주고, 근거가 없는 항목은 비운 채 "추가 확인 필요"를 보여 준다.
//   학생이 고친 항목("직접 수정함")은 다시 채우기·형식 전환으로 덮어쓰지 않는다.
// 편집 내용은 portfolios 표에 자동 저장되고, 저장 결과(저장 중 / 저장됨 / 저장 실패)를 그대로 보여 준다.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { draftAltContent, draftProfileField, draftProject, savePortfolio } from "@/app/(app)/portfolio/actions";
import { kindIcon, kindLabel, ymd } from "@/components/projects/format";
import { LoadingDots } from "@/components/ui/LoadingDots";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { Notice } from "@/components/ui/Notice";
import { Segmented } from "@/components/ui/Segmented";
import { useToast } from "@/components/ui/Toast";
import {
  CHECK_LABEL, CHECK_ORDER, STRUCTURED_DRAFT_PROMPT, TEMPLATES, altRow, emptyAltRow, emptyProfile, period, promptsFor, templateList, topTags,
  type AltRow, type CheckKey, type PortfolioSource, type ProfileDraft, type ProjectDraft, type TemplateId,
} from "@/lib/core/index.ts";
import type { ProjectRow } from "@/lib/server/projects";
import type { Portfolio } from "@/lib/server/student/portfolio";
import {
  altContent, draftTexts, edit, editedCount, fillMissing, growthFromRecords, originClass, photoFiles, profileFromRecords, refill, sectionsFor, withEvidenceDefaults,
  META, ORIGIN_HINT, ORIGIN_LABEL,
  type AiTexts, type ContentMap, type FileInfo, type ProjectContent, type SecKey, type SectionDef, type StructuredAiTexts, type Variant,
} from "./compose";
import { CoverImage } from "./CoverImage";
import { AltSheet, type AltRowX } from "./Sheets";
import { EvidenceEditor } from "./EvidenceEditor";
import { OriginBadge } from "./OriginBadge";
import { PinEditor } from "./PinEditor";
import { emptyItems, PortraitDocument } from "./PortraitDocument";
import { GCAM_STAGES, PURPOSE_INFO, PURPOSE_LABEL, purposeOf, semesterOf, variantOf, type Purpose } from "./purpose";
import { PrintPortal, waitForPrintAssets } from "./PrintPortal";
import { PF_PLACE, basisOf, writePlace } from "./place";
import { ResumeCard } from "./ResumeCard";
import { ResultPanel } from "./ResultPanel";

export type PickProject = ProjectRow & { checks: Record<CheckKey, boolean>; source: PortfolioSource; files: FileInfo[] };
type Step = 1 | 2 | 3;
type SaveState = "saved" | "saving" | "error";
type Patch = Parameters<typeof savePortfolio>[1];
type Progress = { stage: "save" | "draft" | "error"; targets: string[]; done: string[]; failed: string[]; message?: string };
const PROFILE = "__profile";
const MAX = 1000;
const pad = (n: number) => String(n).padStart(2, "0");
// 유형(D144): 거캠용 = detailed 칸, 사회진출용 = simple 칸 (저장 형식 그대로). 화면 이름은 PURPOSE_INFO
const VARIANT_INFO: Record<Variant, { label: string }> = {
  simple: { label: PURPOSE_INFO.career.label },
  detailed: { label: PURPOSE_INFO.gcam.label },
};

// content(jsonb)에 형식(_meta)을 같이 담는다. 서버 타입은 3섹션이라 넓혀서 보낸다 (D005)
// pending: AI 초안을 쓰는 중인 프로젝트. 다 쓰면 비운다 → 도중에 나갔다 오면 '쓰다 멈춘 초안'으로 알린다 (D107)
const pack = (c: ContentMap, v: Variant, pending: string[] = []) =>
  ({ ...c, [META]: pending.length ? { variant: v, pending } : { variant: v } }) as unknown as Record<string, ProjectDraft>;
function unpack(raw: Portfolio["content"]): { content: ContentMap; variant: Variant; pending: string[] } {
  const { [META]: meta, ...rest } = (raw ?? {}) as Record<string, unknown>;
  const m = (meta ?? {}) as { variant?: string; pending?: unknown };
  return { content: rest as ContentMap, variant: m.variant === "detailed" ? "detailed" : "simple", pending: Array.isArray(m.pending) ? m.pending.filter((x): x is string => typeof x === "string") : [] };
}
const priorOf = (c: ProjectContent | undefined): AiTexts => ({ problem: c?.problem, role: c?.role, result: c?.result });

const PURPOSE_COLORS: Record<Purpose, string[]> = {
  gcam: ["#1B2A4A", "#2C6CCB", "#FADC67", "#EAF0FC"],
  career: ["#1B2A4A", "#2C6CCB", "#FADC67", "#EAF0FC"],
};
/** 유형 카드의 문서 썸네일: 표지 + 본문 쪽 (실제 문서와 같은 패널 · 점선 · 대각선 · 색) */
function TypeThumb({ purpose }: { purpose: Purpose }) {
  return (
    <div className="pft-thumb" aria-hidden="true">
      <div className="pft-pg a">
        <div className="s">{purpose === "career" && <span className="av" />}</div>
        <div className="m">{purpose === "gcam"
          ? <><i className="p" /><i className="t" /><i className="t" style={{ width: "55%" }} /><i /><i className="img" style={{ height: 40 }} /><i /><i /></>
          : <><i className="p" /><i className="t" /><i /><i /><i className="img" /><i /><i style={{ width: "70%" }} /></>}</div>
      </div>
      <div className="pft-pg b">
        <div className="s" />
        <div className="m">{purpose === "gcam"
          ? <div className="dotline"><i className="n" /><i /><i /><i className="img" /><i className="n" /><i /><i style={{ width: "70%" }} /></div>
          : <><i className="p" style={{ width: "90%", height: 8 }} /><i className="img" style={{ height: 34 }} /><i className="t" style={{ height: 3, width: "45%" }} /><i /><i /><i className="t" style={{ height: 3, width: "45%" }} /><i /></>}</div>
      </div>
    </div>
  );
}

interface Props {
  projects: PickProject[];
  initial: Portfolio;
  initialStep: Step;
  initialType: TemplateId | null;
  /** 방금까지 편집하던 프로젝트 (같은 세션으로 돌아왔을 때) */
  initialCur?: string | null;
  /** 오랜만에 열었고 이어서 고칠 초안이 있다: 단계 화면 대신 '이어서 할 초안' 카드부터 (D107) */
  welcome?: boolean;
  userName: string;
}

export function PortfolioWizard({ projects, initial, initialStep, initialType, initialCur = null, welcome: welcomeAtStart = false, userName }: Props) {
  const toast = useToast();
  const sources = Object.fromEntries(projects.map((p) => [p.id, p.source]));
  const filesOf = Object.fromEntries(projects.map((p) => [p.id, p.files])) as Record<string, FileInfo[]>;
  const known = (ids: string[]) => ids.filter((id) => sources[id]);
  const start = unpack(initial.content);
  // 새 구성(D015) 전에 만든 초안: 학생 글 보호 원칙상 자동으로 바꾸지 않고, "초안 다시 만들기"를 안내한다
  const [legacy] = useState(() => new Set(Object.entries(start.content).filter(([, c]) => c && (c.problem !== undefined || c.d_problem !== undefined) && c.d_goal === undefined && c.learn === undefined).map(([pid]) => pid)));

  const [id, setId] = useState(initial.id);
  const [type, setType] = useState<TemplateId>(initialType ?? initial.template_id);
  const [variant, setVariantState] = useState<Variant>(start.variant);
  const [order, setOrder] = useState<string[]>(known(initial.project_ids));
  const [selected, setSelected] = useState<string[]>(known(initial.project_ids));
  const [content, setContent] = useState<ContentMap>(start.content);
  const contentRef = useRef(content);
  useEffect(() => { contentRef.current = content; }, [content]);
  const [profile, setProfile] = useState<ProfileDraft | null>(initial.profile);
  const [alt, setAlt] = useState(initial.alt);
  const [built, setBuilt] = useState(!!initial.built_at && known(initial.project_ids).length > 0);
  const [step, setStepState] = useState<Step>(initialStep === 3 && !(initial.built_at && known(initial.project_ids).length) ? 2 : initialStep);
  const [cur, setCur] = useState<string>(() => {
    const ids = known(initial.project_ids);
    // 처음 들어오면 'P 표지 · 나의 소개'부터 (D119: 프로젝트부터 열려 표지가 있는지 몰랐다). 방금 보던 곳이 있으면 그곳
    return initialCur && (initialCur === PROFILE || ids.includes(initialCur)) ? initialCur : PROFILE;
  });
  const [welcome, setWelcome] = useState(welcomeAtStart);
  // 초안에 담았다가 지워진 프로젝트 수 (편집 화면 위 한 줄 안내, 닫을 수 있음)
  const [gone, setGone] = useState(() => (initial.built_at ? initial.project_ids.filter((pid) => !sources[pid]).length : 0));
  // 쓰다 멈춘 AI 초안 (지금 있는 프로젝트만)
  const [stalled, setStalled] = useState<string[]>(() => known(start.pending));
  const [save, setSave] = useState<SaveState>("saved");
  const [preview, setPreview] = useState(false);
  const [viewRecord, setViewRecord] = useState<{ title: string; text: string } | null>(null);
  const [flash, setFlash] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [drafting, setDrafting] = useState(false);
  // 미리보기에서 잰 쪽 번호 (목차에 쓰고, 인쇄본에도 같은 값을 넘긴다)
  const [pageTotal, setPageTotal] = useState(0);
  const [printing, setPrinting] = useState(false);

  // ───── 주소의 ?step 을 맞춘다 (뒤로 가기 대신 단계 표시를 눌러 이동)
  const setStep = (s: Step) => {
    setStepState(s);
    const u = new URL(window.location.href);
    u.searchParams.set("step", String(s));
    u.searchParams.delete("type");
    window.history.replaceState(null, "", u);
    window.scrollTo(0, 0);
  };

  // ───── 저장: 바뀐 내용을 0.7초 모았다가 portfolios 에 한 번에
  const pending = useRef<Patch>({});
  const touchRef = useRef<() => void>(() => {});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idRef = useRef(id);
  useEffect(() => { idRef.current = id; }, [id]);
  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const patch = pending.current;
    if (!Object.keys(patch).length) return true;
    pending.current = {};
    const r = await savePortfolio(idRef.current, patch);
    if (!r.ok || !r.data) {
      pending.current = { ...patch, ...pending.current };
      setSave("error");
      toast("포트폴리오를 저장하지 못했어요: " + r.message);
      return false;
    }
    idRef.current = r.data.id;
    setId(r.data.id);
    setSave(Object.keys(pending.current).length ? "saving" : "saved");
    return true;
  }, [toast]);
  const queue = useCallback((patch: Patch, now = false) => {
    touchRef.current();
    pending.current = { ...pending.current, ...patch };
    setSave("saving");
    if (timer.current) clearTimeout(timer.current);
    if (now) void flush();
    else timer.current = setTimeout(() => void flush(), 700);
  }, [flush]);
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); void flush(); } }, [flush]);

  // 연결 그래프에서 서식을 골라 들어오면 그 서식을 저장
  useEffect(() => { if (initialType && initialType !== initial.template_id) queue({ template_id: initialType }, true); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // 지워진 프로젝트는 초안 목록에서도 빼 둔다 (글은 지우지 않는다: 같은 id 가 돌아올 일은 없지만 학생 글은 남긴다)
  useEffect(() => { if (gone && order.length) queue({ project_ids: order }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 마지막으로 보던 곳 (D107): 브라우저 세션 쿠키. 단계·프로젝트를 옮기거나 고칠 때마다 시각을 새로 적는다
  const welcomeRef = useRef(welcome);
  useEffect(() => { welcomeRef.current = welcome; }, [welcome]);
  const touch = useCallback(() => {
    if (welcomeRef.current) return; // 카드만 보고 나가면 '오랜만' 상태를 그대로 둔다
    document.cookie = `${PF_PLACE}=${encodeURIComponent(writePlace(stepRef.current, curRef.current))}; path=/; SameSite=Lax`;
  }, []);
  const stepRef = useRef(step), curRef = useRef(cur);
  useEffect(() => { touchRef.current = touch; }, [touch]);
  useEffect(() => { stepRef.current = step; curRef.current = cur; touch(); }, [step, cur, welcome, touch]);

  // 마스코트 채팅(D113): 지금 편집 중인 프로젝트를 알려 주고, 채팅에서 [적용]한 칸 글을 받아 넣는다
  useEffect(() => {
    document.body.dataset.rcProject = cur !== PROFILE ? cur : "";
    // 도우미가 '지금 어느 문서를 쓰는지' 알게 (D119): profile = 표지·나의 소개, 그 밖엔 "01 프로젝트 이름"
    document.body.dataset.rcDoc = cur === PROFILE ? "profile" : `${pad(order.indexOf(cur) + 1)} ${sources[cur]?.title ?? ""}`;
    document.body.dataset.rcVariant = variant;
    document.body.dataset.rcTemplate = TEMPLATES[type].type === "altform" ? "altform" : "portfolio";
    return () => { delete document.body.dataset.rcProject; delete document.body.dataset.rcVariant; delete document.body.dataset.rcTemplate; delete document.body.dataset.rcDoc; };
  }, [cur, variant, type, order]); // eslint-disable-line react-hooks/exhaustive-deps
  const applyRef = useRef<(pid: string, key: string, text: string) => boolean>(() => false);
  const applyAltRef = useRef<(row: number, text: string) => boolean>(() => false);
  const applyProfRef = useRef<(field: string, text: string) => boolean>(() => false);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ pid: string; key: string; text: string }>).detail;
      if (applyRef.current(d.pid, d.key, d.text)) e.preventDefault();
    };
    const onAlt = (e: Event) => {
      const d = (e as CustomEvent<{ row: number; text: string }>).detail;
      if (applyAltRef.current(d.row, d.text)) e.preventDefault();
    };
    window.addEventListener("rc:assistant-section", on);
    const onProf = (e: Event) => {
      const d = (e as CustomEvent<{ field: string; text: string }>).detail;
      if (applyProfRef.current(d.field, d.text)) e.preventDefault();
    };
    window.addEventListener("rc:assistant-alt", onAlt);
    window.addEventListener("rc:assistant-profile", onProf);
    return () => { window.removeEventListener("rc:assistant-section", on); window.removeEventListener("rc:assistant-alt", onAlt); window.removeEventListener("rc:assistant-profile", onProf); };
  }, []);

  /** 내용 바꾸기 + 저장 예약 */
  const putContent = (next: ContentMap, v: Variant = variant) => { setContent(next); queue({ content: pack(next, v) }); };

  // 예전에 저장한 포트폴리오(3섹션만 있음)를 열거나 형식을 바꾸면, 이 형식에 없는 항목만 기록으로 채워 보여 준다.
  // 보기만 해서는 저장하지 않는다 (학생이 고치면 그때 함께 저장된다).
  useEffect(() => {
    if (TEMPLATES[type].type !== "portfolio") return;
    let changed = false;
    const next = { ...content };
    for (const pid of order) {
      if (!sources[pid]) continue;
      const filled = fillMissing(next[pid], sources[pid], variant, { prior: variant === "detailed" ? priorOf(next[pid]) : null });
      const withEv = withEvidenceDefaults(filled, filesOf[pid] ?? []);
      if (JSON.stringify(withEv) !== JSON.stringify(next[pid])) { next[pid] = withEv; changed = true; }
    }
    if (changed) setContent(next);
  }, [variant, order, type]); // eslint-disable-line react-hooks/exhaustive-deps

  function setVariant(v: Variant) {
    if (v === variant) return;
    setVariantState(v);
    queue({ content: pack(content, v) });
  }

  const tpl = TEMPLATES[type];
  const purpose = purposeOf(variant);
  const prof = profile ?? emptyProfile();

  // ───── 1단계: 거캠용 / 사회진출용 (D144) + 대체서식은 따로
  function step1() {
    const isP = tpl.type === "portfolio";
    const alt = TEMPLATES["altform-dongguk-2027"];
    const pick = (pu: Purpose) => {
      if (tpl.type !== "portfolio") { setType("portfolio-project"); queue({ template_id: "portfolio-project" }); }
      setVariant(variantOf(pu));
    };
    const card = (pu: Purpose) => {
      const info = PURPOSE_INFO[pu], on = isP && purpose === pu;
      return (
        <div key={pu} className={"pft-card " + pu + (on ? " sel" : "")} role="radio" aria-checked={on} tabIndex={0}
          onClick={() => pick(pu)} onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); pick(pu); } }}>
          <span className="radio"><Icon name="check" /></span>
          <TypeThumb purpose={pu} />
          <div>
            <span className="pft-tag">{info.tagline}</span>
            <h3>{info.full}</h3>
            <div className="d">{info.desc}</div>
            <ul>{info.points.map((x) => <li key={x}>{x}</li>)}</ul>
            <div className="pft-swatch" aria-hidden="true">{PURPOSE_COLORS[pu].map((c) => <i key={c} style={{ background: c }} />)}</div>
          </div>
        </div>
      );
    };
    return (
      <>
        <h1 className="title">어떤 포트폴리오를 만들까요?</h1>
        <p className="subtitle">목적에 맞는 유형을 고르면 RE:Cord가 내 프로젝트 기록으로 초안을 먼저 채워 둬요. 두 유형 모두 A4 세로 PDF로 저장돼요.</p>
        <div className="pft-grid" role="radiogroup" aria-label="포트폴리오 유형">{card("gcam")}{card("career")}</div>
        {isP && <p className="hint" style={{ marginTop: 10 }}>같은 프로젝트를 담아도 유형마다 목차·문장·사진 배치가 달라요. 편집 화면에서도 바꿀 수 있고, 이미 쓴 글은 유형별로 그대로 남아요.</p>}
        <div className="pft-alt">
          <h2>대학 제출 서류</h2>
          <button className={"type-card tpl" + (type === alt.id ? " sel" : "")} role="radio" aria-checked={type === alt.id}
            onClick={() => { setType(alt.id); queue({ template_id: alt.id }); }}>
            <span className="radio"><Icon name="check" /></span>
            <h3>{alt.name}</h3>
            <div className="d">{alt.desc}</div>
            <div className="tpl-meta">학교가 정한 칸 그대로 · 칸마다 기록에서 찾은 문장</div>
          </button>
        </div>
        {tpl.notice === "form" && <Notice type="form" />}
        <div className="pf-foot">
          <div className="msg"><svg className="sprout sp" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2.5" /><path d="M8 8h8M8 12h8M8 16h5" /></svg><span><b>진로가 정해지지 않아도 시작할 수 있어요.</b></span></div>
          <button className="btn primary" onClick={() => setStep(2)}>{isP ? `${PURPOSE_INFO[purpose].full}로 시작` : "이 서식으로 시작"} <Icon name="arrowR" /></button>
        </div>
      </>
    );
  }

  // ───── AI 초안 (기존 draftProject). 실패하면 이유(문자열)를 돌려준다
  async function aiDraft(pid: string): Promise<StructuredAiTexts | string> {
    if (!idRef.current) return "포트폴리오가 아직 저장되지 않았어요";
    const r = await draftProject(idRef.current, pid);
    if (!r.ok) return r.message;
    return draftTexts(r.data); // 간단형 6 + 상세형 10 칸 (D058)
  }

  /** 처음 담는 프로젝트의 초안: 간단형·상세형 둘 다 채운다 (형식을 바꿔도 AI 를 다시 부르지 않게) */
  const firstDraft = (pid: string, structured: StructuredAiTexts | null, base?: ProjectContent): ProjectContent =>
    ({ ...withEvidenceDefaults(refill(refill(base, sources[pid], "simple", { structured }), sources[pid], "detailed", { structured }), filesOf[pid] ?? []), _basis: basisOf(sources[pid]) });

  // ───── 2단계: 고른 순서 = 문서 순서. 위·아래로 바꾸고, 사회진출용은 대표 프로젝트를 고른다 (D144)
  function toggle(pid: string) {
    setSelected((s) => (s.includes(pid) ? s.filter((x) => x !== pid) : [...s, pid]));
  }
  function moveSel(pid: string, d: number) {
    setSelected((s) => {
      const i = s.indexOf(pid), j = i + d;
      if (i < 0 || j < 0 || j >= s.length) return s;
      const n = [...s]; [n[i], n[j]] = [n[j], n[i]]; return n;
    });
  }
  // 아직 초안이 없는 프로젝트의 대표 표시는 초안을 만들 때 넣는다 (content 에 미리 넣으면 '이미 쓴 초안'으로 보여 AI 초안을 건너뛴다)
  const [featPick, setFeatPick] = useState<string[]>([]);
  const isFeat = (pid: string) => (content[pid] ? !!content[pid].featured : featPick.includes(pid));
  function toggleFeat(pid: string) {
    if (content[pid]) putContent({ ...content, [pid]: { ...content[pid], featured: !content[pid].featured } });
    else setFeatPick((f) => (f.includes(pid) ? f.filter((x) => x !== pid) : [...f, pid]));
  }
  async function build(pick: string[] = selected) {
    if (!pick.length) return;
    // 2단계에서 고른·옮긴 순서 그대로 (D144: 전에는 기존 순서를 유지하고 새 프로젝트를 뒤에 붙였다)
    const nextOrder = [...pick];
    const isP = TEMPLATES[type].type === "portfolio";
    // 처음 담는 프로젝트만 초안을 새로 만든다. 이미 있는 글(고친 글 포함)은 그대로 둔다.
    const fresh = nextOrder.filter((pid) => !content[pid]);
    const nextContent = { ...content };
    for (const pid of fresh) nextContent[pid] = { ...firstDraft(pid, null), ...(featPick.includes(pid) ? { featured: true } : {}) };
    // 대체서식: 프로젝트마다 한 행 (활동명·기간 + 활동내용 기본값). 이미 있는 행·쓴 활동내용은 그대로
    const keep = alt.rows.filter((r) => !r.pid || nextOrder.includes(r.pid)) as AltRowX[];
    for (const pid of nextOrder) {
      if (keep.some((r) => r.pid === pid)) continue;
      const row: AltRowX = altRow(sources[pid]);
      const c = altContent(sources[pid], TEMPLATES["altform-dongguk-2027"].contentLimit ?? 100);
      if (c) { row.content = c.text; row.src = c.origin; }
      keep.push(row);
    }
    const rows = [...keep.filter((r) => r.pid || r.name || r.content), ...keep.filter((r) => !(r.pid || r.name || r.content))];
    while (rows.length < (TEMPLATES["altform-dongguk-2027"].minRows ?? 5)) rows.push(emptyAltRow());
    const nextAlt = { ...alt, rows: rows.slice(0, TEMPLATES["altform-dongguk-2027"].maxRows ?? 10) as AltRow[] };
    const nextProfile = profile ?? { ...emptyProfile(), skills: topTags(nextOrder.map((p) => sources[p])).join(", "), ...profileFromRecords(nextOrder.map((p) => sources[p]), nextContent, variant) };
    setOrder(nextOrder); setContent(nextContent); setAlt(nextAlt); setProfile(nextProfile); setBuilt(true);
    setCur(PROFILE);
    const aiTargets = isP ? fresh : [];
    queue({ template_id: type, project_ids: nextOrder, content: pack(nextContent, variant, aiTargets), alt: nextAlt, profile: nextProfile, built_at: new Date().toISOString() });

    setProgress({ stage: "save", targets: aiTargets, done: [], failed: [] });
    if (!(await flush())) {
      setProgress({ stage: "error", targets: [], done: [], failed: [], message: "포트폴리오를 저장하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요." });
      return;
    }
    if (aiTargets.length) {
      setProgress({ stage: "draft", targets: aiTargets, done: [], failed: [] });
      const results = await Promise.all(aiTargets.map(async (pid) => {
        const r = await aiDraft(pid);
        setProgress((p) => p && ({ ...p, done: [...p.done, pid], failed: typeof r === "string" ? [...p.failed, pid] : p.failed }));
        return r;
      }));
      const merged = { ...nextContent };
      aiTargets.forEach((pid, i) => { const r = results[i]; if (typeof r !== "string") merged[pid] = { ...firstDraft(pid, r, merged[pid]), ...(merged[pid]?.featured ? { featured: true } : {}) }; });
      const err = results.find((r): r is string => typeof r === "string");
      putContent(merged);
      setStalled([]);
      // 표지 소개는 AI 초안이 오기 전 기록 발췌로 먼저 만들어졌다. 학생이 아직 소개를 만든 적 없으면 AI 초안으로 다시 (D047)
      if (!profile) {
        const auto = profileFromRecords(nextOrder.map((p) => sources[p]), merged, variant);
        const next = { ...nextProfile, ...auto };
        setProfile(next); queue({ profile: next });
      }
      toast(err ? `AI 초안을 받지 못한 프로젝트는 개요·기록 문장으로 채웠어요 (${err})` : "초안을 준비했어요 · 기록과 다른 곳이 없는지 확인해 주세요");
    } else {
      if (!isP) {
        // 대체서식: 이번에 새로 담은 프로젝트 행의 활동내용을 AI 로 (D110). 실패한 행은 기록 발췌가 남는다
        const was = new Set((alt.rows as AltRowX[]).map((r) => r.pid).filter(Boolean));
        const fresh = (nextAlt.rows as AltRowX[]).filter((r) => r.pid && !was.has(r.pid) && sources[r.pid]).map((r) => r.pid!);
        if (fresh.length) {
          setProgress({ stage: "draft", targets: fresh, done: [], failed: [] });
          const results = await Promise.all(fresh.map(async (pid) => {
            const r = await draftAltContent(pid, altLimit);
            setProgress((p) => p && ({ ...p, done: [...p.done, pid], failed: r.ok ? p.failed : [...p.failed, pid] }));
            return { pid, r };
          }));
          const rows = (nextAlt.rows as AltRowX[]).map((row) => { const h = results.find((x) => x.pid === row.pid); return h?.r.ok ? { ...row, content: h.r.data, src: "ai" as const } : row; });
          setAltNext({ ...nextAlt, rows: rows as AltRow[] });
          const failed = results.filter((x) => !x.r.ok).length;
          toast(failed ? `${failed}개 행은 AI 로 쓰지 못해 기록 문장을 옮겨 두었어요` : "활동내용 초안을 썼어요 · 기관명이 없고 사실과 맞는지 확인해 주세요");
        } else toast("활동명·기간·활동내용 초안을 채웠어요");
      } else toast("편집을 시작해요 · 이미 쓴 글은 그대로 두었어요");
    }
    setProgress(null);
    setStep(3);
  }

  /** 쓰다 멈춘 AI 초안 이어 쓰기 (학생이 누를 때만). 직접 고친 칸은 refill 이 지킨다 */
  async function resumeStalled() {
    const targets = stalled.filter((pid) => sources[pid]);
    if (!targets.length) { setStalled([]); return; }
    queue({ content: pack(content, variant, targets) }, true);
    setProgress({ stage: "draft", targets, done: [], failed: [] });
    const results = await Promise.all(targets.map(async (pid) => {
      const r = await aiDraft(pid);
      setProgress((p) => p && ({ ...p, done: [...p.done, pid], failed: typeof r === "string" ? [...p.failed, pid] : p.failed }));
      return r;
    }));
    const merged = { ...content };
    targets.forEach((pid, i) => { const r = results[i]; if (typeof r !== "string") merged[pid] = firstDraft(pid, r, merged[pid]); });
    putContent(merged);
    setStalled([]);
    setProgress(null);
    const err = results.find((r): r is string => typeof r === "string");
    toast(err ? `AI 초안을 받지 못한 프로젝트는 지금 글을 그대로 두었어요 (${err})` : "멈췄던 초안을 마저 썼어요 · 기록과 다른 곳이 없는지 확인해 주세요");
  }
  /** 기록이 바뀐 걸 알고도 지금 글을 그대로 쓰기로: 지문만 새로 적는다 */
  function keepBasis(pid: string) {
    putContent({ ...content, [pid]: { ...(content[pid] ?? {}), _basis: basisOf(sources[pid]) } });
  }
  const changed = (pid: string) => { const b = content[pid]?._basis; return !!b && !!sources[pid] && b !== basisOf(sources[pid]); };
  function step2() {
    const isP = tpl.type === "portfolio";
    const card = (p: PickProject) => {
      const on = selected.includes(p.id), no = selected.indexOf(p.id);
      return (
        <div key={p.id} className={"pick" + (on ? " sel" : "")} role="checkbox" aria-checked={on} tabIndex={0}
          onClick={() => toggle(p.id)} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === " " || e.key === "Enter")) { e.preventDefault(); toggle(p.id); } }}>
          <span className="cb">{on && <Icon name="check" />}</span>
          <div style={{ flex: 1 }}>
            <b>{on && <span className="pick-no">{pad(no + 1)}</span>}{p.title}</b>
            <div className="pp">{period(p)} · 자료 {p.record_count}개{content[p.id] ? " · 이미 쓴 초안이 있어요" : ""}</div>
            <div className="chips">
              {CHECK_ORDER.map((k) => <span key={k} className={"chip" + (p.checks[k] ? " on" : "")}>{p.checks[k] ? "✓ " : "— "}{CHECK_LABEL[k]}</span>)}
            </div>
          </div>
          {on && (
            <div className="pick-tools" onClick={(e) => e.stopPropagation()}>
              {isP && purpose === "career" && (
                <button type="button" className={"btn sm" + (isFeat(p.id) ? " feat-on" : "")} aria-pressed={isFeat(p.id)} onClick={() => toggleFeat(p.id)}>
                  <Icon name="star" />{isFeat(p.id) ? "대표 프로젝트" : "대표로 지정"}
                </button>
              )}
              <button type="button" className="icon-btn" disabled={no === 0} onClick={() => moveSel(p.id, -1)} aria-label="앞으로"><Icon name="up" /></button>
              <button type="button" className="icon-btn" disabled={no === selected.length - 1} onClick={() => moveSel(p.id, 1)} aria-label="뒤로"><Icon name="down" /></button>
            </div>
          )}
        </div>
      );
    };
    // 고른 프로젝트를 고른 순서대로 위에, 나머지는 원래 순서로
    const list = [...selected.map((id) => projects.find((p) => p.id === id)).filter((p): p is PickProject => !!p), ...projects.filter((p) => !selected.includes(p.id))];
    return (
      <>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 8 }}>
          <div>
            <h1 className="title">담을 프로젝트를 선택해 주세요.</h1>
            <p className="subtitle">{isP ? <>고른 순서대로 문서에 담겨요 · <b>{PURPOSE_INFO[purpose].full}</b>{purpose === "career" ? " · ★ 대표 프로젝트는 표지에 크게 나와요" : " · 한 학기 활동을 시간 순서로 놓아 보세요"}</> : "기록에서 확인된 항목을 보고 골라요."}</p>
          </div>
          <div className="legend-chips"><span className="chip on">✓ 기록 있음</span><span className="chip">— 미확인</span></div>
        </div>
        {projects.length ? list.map(card) : (
          <div className="card panel empty-note" style={{ marginTop: 16 }}>
            프로젝트가 없어요. 먼저 프로젝트를 만들어 주세요.<br />
            <Link className="btn sm primary" href="/projects" style={{ marginTop: 10 }}>프로젝트 관리로 가기</Link>
          </div>
        )}
        <div className="pf-foot">
          <div className="msg"><span><b>{selected.length}개 선택</b><small>{tpl.type === "altform" ? "활동명·기간과 활동내용 초안을 프로젝트 기록에서 가져와요." : "RE:Cord가 기록을 바탕으로 초안을 먼저 채워 둬요. 기록에 없는 내용은 쓰지 않아요."}</small></span></div>
          <button className="btn primary" disabled={!selected.length || save === "saving" || !!progress} onClick={() => build()}>
            {progress ? <><Icon name="sparkle" />준비하는 중<LoadingDots /></> : tpl.type === "altform" ? <><Icon name="pen" />초안 채우고 편집 시작</> : <><Icon name="sparkle" />초안 만들기</>}
          </button>
        </div>
      </>
    );
  }

  // ───── 초안 준비 화면 (실제 단계와 실제 완료 수만 보여 준다 · 가짜 진행률 없음, D008)
  function progressOverlay() {
    if (!progress) return null;
    const names = order.filter((pid) => sources[pid]);
    const err = progress.stage === "error";
    return (
      <div className="build-overlay" role="dialog" aria-modal="true" aria-labelledby="build-title">
        <div className="build-card" aria-live="polite">
          {err ? <div className="build-err"><Icon name="info" /></div> : <div className="rc-loader" aria-hidden="true"><i /><i /><i /></div>}
          <h2 id="build-title">{err ? "잠시 문제가 생겼어요" : progress.stage === "save" ? "프로젝트 기록을 확인하고 있어요." : "포트폴리오 초안을 준비하고 있어요."}</h2>
          <p>
            {err ? progress.message
              : progress.stage === "save" ? `선택한 ${names.length}개 프로젝트를 담고 있어요.`
              : `기록 문장을 근거로 초안을 쓰고 있어요 · ${progress.done.length}/${progress.targets.length}개 프로젝트 완료`}
          </p>
          {progress.stage === "draft" && (
            <ul className="build-list">
              {names.map((pid) => {
                const target = progress.targets.includes(pid);
                const done = progress.done.includes(pid), failed = progress.failed.includes(pid);
                return (
                  <li key={pid} className={done ? (failed ? "fail" : "done") : target ? "wait" : "keep"}>
                    <span className="bl-ico">{done ? (failed ? "!" : <Icon name="check" />) : target ? <span className="spinner" /> : "–"}</span>
                    <span className="bl-t">{sources[pid].title}</span>
                    <small>{done ? (failed ? "개요·기록 문장으로 채움" : "초안 완료") : target ? "초안 쓰는 중" : "이미 쓴 글 유지"}</small>
                  </li>
                );
              })}
            </ul>
          )}
          {err && (
            <div className="modal-actions" style={{ justifyContent: "center" }}>
              <button className="btn" onClick={() => setProgress(null)}>닫기</button>
              <button className="btn primary" onClick={() => { setProgress(null); void build(); }}><Icon name="refresh" />다시 시도</button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ───── 3단계 (프로젝트 포트폴리오)
  function setSec(pid: string, k: SecKey, v: string) {
    putContent({ ...content, [pid]: edit(content[pid], k, v.slice(0, MAX)) });
  }
  function setField(pid: string, patch: Partial<ProjectContent>) {
    putContent({ ...content, [pid]: { ...(content[pid] ?? {}), ...patch } });
  }
  const profRef = useRef(prof);
  useEffect(() => { profRef.current = prof; });
  function setPins(pins: NonNullable<ProfileDraft["photos"]>) {
    const next = { ...profRef.current, photos: pins };
    profRef.current = next;
    setProfile(next); queue({ profile: next });
  }
  function setProf(k: Exclude<keyof ProfileDraft, "photos">, v: string) {
    const next = { ...profRef.current, [k]: v };
    profRef.current = next;
    setProfile(next); queue({ profile: next });
  }
  function move(d: number) {
    const i = order.indexOf(cur), j = i + d;
    if (i < 0 || j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    setOrder(next); queue({ project_ids: next });
    setFlash(true); setTimeout(() => setFlash(false), 900);
    toast(`${pad(i + 1)} → ${pad(j + 1)}번으로 옮겼어요`);
  }
  /** AI 초안 다시 만들기 (학생이 누를 때만). 직접 고친 항목은 그대로 둔다 */
  async function redraft(pid: string) {
    const c = content[pid], n = editedCount(c, "simple") + editedCount(c, "detailed");
    const msg = n
      ? `직접 고친 ${n}개 항목은 그대로 두고, 나머지 항목만 새 초안으로 바꿀까요?`
      : "지금 초안을 새 초안으로 바꿀까요? (AI 초안 → 개요 → 기록 발췌 순서로 다시 채워요)";
    if (!window.confirm(msg)) return;
    setDrafting(true);
    const r = await aiDraft(pid);
    setDrafting(false);
    // 실패하면 지금 글을 그대로 둔다. 성공하면 두 형식을 함께 다시 채우되 직접 고친 칸은 지킨다 (D058)
    if (typeof r === "string") { toast(`AI 초안을 받지 못했어요. 지금 글은 그대로 두었어요 (${r})`); return; }
    const simple = refill(c, sources[pid], "simple", { structured: r });
    putContent({ ...content, [pid]: { ...refill(simple, sources[pid], "detailed", { structured: r, prior: priorOf(c) }), _basis: basisOf(sources[pid]) } });
    toast("새 초안으로 바꿨어요 · 기록과 다른 곳이 없는지 확인해 주세요");
  }
  applyProfRef.current = (field, text) => {
    if (TEMPLATES[type].type !== "portfolio" || !["slogan", "skills", "motivation", "aspiration"].includes(field)) return false;
    setCur(PROFILE);
    if (welcome) setWelcome(false);
    if (step !== 3) setStep(3);
    setProf(field as Exclude<keyof ProfileDraft, "photos">, text);
    toast("도우미가 제안한 글을 넣었어요 · 내 말로 다듬어 주세요");
    return true;
  };
  applyAltRef.current = (row, text) => {
    if (TEMPLATES[type].type !== "altform") return false;
    const rows = altRef.current.rows as AltRowX[];
    if (!rows[row - 1]) return false;
    setAltNext({ ...altRef.current, rows: rows.map((r, j) => (j === row - 1 ? { ...r, content: text, src: "edited" as const } : r)) as AltRow[] });
    toast(`도우미가 제안한 활동내용을 ${row}행에 넣었어요 · 기관명이 없는지 확인해 주세요`);
    return true;
  };
  applyRef.current = (pid, key, text) => {
    if (!sources[pid] || !order.includes(pid)) return false;
    setCur(pid);
    if (welcome) setWelcome(false);
    if (step !== 3) setStep(3);
    // 지금 보이는 형식의 짝 칸으로 (간단형 화면에서 상세형 칸을 고치면 보이지 않는다)
    const PAIR: Record<string, string> = { problem: "d_problem", role: "d_role", process: "d_process", result: "d_result", learn: "d_learning" };
    const k = variant === "detailed" ? PAIR[key] ?? key : Object.entries(PAIR).find(([, d]) => d === key)?.[0] ?? key;
    putContent({ ...contentRef.current, [pid]: edit(contentRef.current[pid], k as SecKey, text.slice(0, MAX)) });
    toast("도우미가 제안한 글을 넣었어요 · 내 말로 다듬어 주세요");
    return true;
  };
  /** 이 칸만 AI 로 다시 쓰기 (D111): 같은 근거 검증을 거친 초안에서 이 칸만 가져온다. 직접 고친 칸은 묻는다 */
  const [secBusy, setSecBusy] = useState<string | null>(null);
  async function aiSec(pid: string, sec: SectionDef) {
    const c = content[pid];
    if (c?._src?.[sec.key] === "edited" && (c?.[sec.key] ?? "").trim() && !window.confirm(`직접 고친 "${sec.label}"을(를) AI 글로 바꿀까요?`)) return;
    setSecBusy(pid + ":" + sec.key);
    const r = await aiDraft(pid);
    setSecBusy(null);
    if (typeof r === "string") { toast(`AI 가 쓰지 못했어요. 지금 글은 그대로예요 (${r})`); return; }
    const latest = contentRef.current[pid];
    const next = refill(latest, sources[pid], variant, { structured: r, keys: [sec.key], force: true, prior: variant === "detailed" ? priorOf(latest) : null });
    if (!(next[sec.key] ?? "").trim()) { toast("기록에서 이 칸의 근거를 찾지 못해 그대로 두었어요. 프로젝트 기록을 보완하면 쓸 수 있어요."); return; }
    putContent({ ...contentRef.current, [pid]: next });
    toast(`"${sec.label}"을(를) 다시 썼어요 · 기록과 다른 곳이 없는지 확인해 주세요`);
  }
  /** 항목 하나를 기록(개요·원문 발췌)으로 다시 채우기 */
  function refillSec(pid: string, sec: SectionDef) {
    const c = content[pid];
    if ((c?.[sec.key] ?? "").trim() && !window.confirm(`"${sec.label}"의 지금 글을 기록에서 다시 채운 글로 바꿀까요?`)) return;
    const next = refill(c, sources[pid], variant, { keys: [sec.key], force: true, prior: variant === "detailed" ? priorOf(c) : null });
    if (!(next[sec.key] ?? "").trim()) { toast("기록에서 이 항목의 근거를 찾지 못했어요. 프로젝트 관리에서 기록을 보완해 주세요."); return; }
    putContent({ ...content, [pid]: next });
    toast(`${ORIGIN_LABEL[next._src?.[sec.key] ?? "record"]} · 읽어 보고 다듬어 주세요`);
  }
  const saveBadge = (
    <span className="save-state" role="status">
      {save === "saving" ? <><Icon name="refresh" /> 저장 중…</> : save === "error" ? <><Icon name="info" /> 저장 실패</> : <><Icon name="check" /> 저장됨</>}
    </span>
  );
  function prompts(keys: [TemplateId, PortfolioSource[]][], live = false) {
    // 개발자용 지시문은 학생 화면에 보이지 않게 (D047). 주소에 ?dev=1 이면 보인다
    if (typeof window === "undefined" || !new URLSearchParams(window.location.search).has("dev")) return null;
    return (
      <details className="prompt-box">
        <summary>{live ? "프롬프트 보기 · AI 초안에 쓰는 지시문" : "프롬프트 보기 · AI 를 연결하면 보낼 지시문 (지금은 AI 미연결)"}</summary>
        {live ? <pre>{STRUCTURED_DRAFT_PROMPT}</pre> : keys.flatMap(([t, ps]) => Object.values(promptsFor(t, ps)).map((txt, i) => <pre key={t + i}>{txt}</pre>))}
      </details>
    );
  }

  function orderList() {
    const isP = cur === PROFILE;
    return (
      <div className="card panel">
        <h2 style={{ fontSize: 13, marginBottom: 12 }}>문서 구성</h2>
        <button className={"ord-item" + (isP ? " sel" : "")} onClick={() => setCur(PROFILE)}><span className="no">P</span>{purpose === "gcam" ? "표지 · 소개 · 회고" : "표지 · 나의 소개"}{isP && <small>현재 편집 중</small>}</button>
        {order.map((pid, i) => (
          <button key={pid} className={"ord-item" + (pid === cur ? " sel" : "")} onClick={() => setCur(pid)}>
            <span className="no">{pad(i + 1)}</span>{sources[pid].title}
            {changed(pid) && <span className="ord-dot" title="초안을 만든 뒤 기록이 바뀌었어요" aria-label="기록이 바뀜" />}
            {pid === cur && <small>현재 편집 중</small>}
          </button>
        ))}
        <div className="ord-btns">
          <button className="btn" onClick={() => move(-1)} disabled={isP || order.indexOf(cur) === 0}><Icon name="up" /> 위로</button>
          <button className="btn" onClick={() => move(1)} disabled={isP || order.indexOf(cur) === order.length - 1}><Icon name="down" /> 아래로</button>
        </div>
        <button className="btn sm block" onClick={() => setStep(2)}>프로젝트 다시 고르기</button>
      </div>
    );
  }

  // 표지·소개·회고 쪽에 들어가는 값 (유형별로 칸과 이름이 다르다, D144). 저장은 같은 profile jsonb
  type ProfKey = Exclude<keyof ProfileDraft, "photos">;
  const PROFILE_UI: Record<Purpose, { k: ProfKey; label: string; guide: string; ph: string; rows?: number; limit?: number }[]> = {
    gcam: [
      { k: "title", label: "포트폴리오 제목", guide: "표지에 크게 들어가요.", ph: "예: 질문에서 시작한 한 학기", limit: 40 },
      { k: "semester", label: "학기", guide: "표지와 한 학기 돌아보기에 들어가요. 비우면 프로젝트 기간으로 정해요.", ph: `예: ${semesterOf(order.map((p) => sources[p]).filter(Boolean)) || "2026년 2학기"}`, limit: 20 },
      { k: "slogan", label: "학기를 대표하는 한 줄 소개", guide: "표지 제목 아래 들어가요.", ph: "예: 관찰한 것을 기록하고, 기록으로 다시 고친 학기", limit: 40 },
      { k: "education", label: "소속", guide: "표지 이름 아래 들어가요.", ph: "예: 거꾸로캠퍼스 OO랩" },
      { k: "skills", label: "주요 학습 주제", guide: "한 학기 돌아보기에 들어가요. 쉼표로 나눠요.", ph: "예: 사용자 조사, 데이터 분석", limit: 120 },
      { k: "motivation", label: "한 학기 활동 소개", guide: "한 학기 돌아보기 첫 글이에요. 어떤 문제에 관심을 두고 어떤 활동을 했는지.", ph: "기록 문장 넣기를 누르면 각 프로젝트의 시작 계기 문장을 가져와요.", rows: 6, limit: 1000 },
      { k: "growth", label: "성장했다고 느끼는 부분", guide: "학기 전체 회고에 들어가요.", ph: "기록 문장 넣기를 누르면 기록의 배움·느낀 점 문장을 가져와요.", rows: 4, limit: 800 },
      { k: "memorable", label: "기억에 남는 활동", guide: "학기 전체 회고에 들어가요. 직접 적어요.", ph: "예: 처음 인터뷰를 다시 설계했던 날", rows: 3, limit: 600 },
      { k: "aspiration", label: "앞으로 발전시키고 싶은 부분", guide: "학기 전체 회고 마지막에 들어가요.", ph: "기록 문장 넣기를 누르면 기록의 '다음에·앞으로' 문장을 가져와요.", rows: 4, limit: 1000 },
    ],
    career: [
      { k: "slogan", label: "나를 나타내는 한 줄 소개", guide: "표지 인사말(안녕하세요 / ○○ / 이름입니다)의 ○○ 자리에 들어가요.", ph: "예: 관찰에서 출발해 근거로 개선하는 학생", limit: 40 },
      { k: "field", label: "관심 분야 · 진로 방향", guide: "표지와 강점 쪽에 들어가요. 정해지지 않았으면 관심 있는 주제만 적어도 돼요.", ph: "예: 사용자 경험(UX) 설계, 공공 데이터 서비스", limit: 120 },
      { k: "education", label: "학력 · 소속", guide: "표지와 강점 쪽에 들어가요.", ph: "예: OO고등학교 재학 (2024.03 ~ )" },
      { k: "skills", label: "핵심 역량 키워드", guide: "기록에서 확인된 키워드만 역량 표에 들어가요(근거 프로젝트가 있는 것만). 쉼표로 나눠요.", ph: "예: 설문 조사, 데이터 분석", limit: 120 },
      { k: "motivation", label: "나의 소개", guide: "강점과 역량 쪽 첫 글이에요. 어떤 문제에 관심을 갖고 프로젝트를 해 왔는지.", ph: "기록 문장 넣기를 누르면 각 프로젝트의 시작 계기 문장을 가져와요.", rows: 6, limit: 1000 },
      { k: "aspiration", label: "앞으로의 방향 · 포부", guide: "마지막 쪽에 들어가요. 도전하고 싶은 분야와 키우고 싶은 역량.", ph: "기록 문장 넣기를 누르면 기록의 '다음에·앞으로' 문장을 가져와요.", rows: 5, limit: 1000 },
      { k: "awards", label: "수상 · 자격 (직접 입력)", guide: "기록에 없는 항목은 비워 두세요.", ph: "한 줄에 하나씩", rows: 3, limit: 500 },
      { k: "link", label: "포트폴리오 · SNS 링크", guide: "", ph: "예: https://…" },
    ],
  };
  function fillProfile(k: "motivation" | "aspiration" | "growth") {
    const ps = order.map((p) => sources[p]).filter(Boolean);
    const v = k === "growth" ? growthFromRecords(ps) : profileFromRecords(ps, content, variant)[k];
    if (!v) return toast("기록에서 가져올 문장을 찾지 못했어요. 직접 적어 주세요.");
    if ((prof[k] ?? "").trim() && !window.confirm("지금 쓴 글을 기록에서 가져온 문장으로 바꿀까요?")) return;
    setProf(k, v);
    toast("기록 원문 문장을 그대로 가져왔어요 · 내 말로 다듬어 주세요");
  }
  // 표지·나의 소개 AI (D118): 담은 프로젝트 기록 + 지금 쓴 칸 글을 근거로 한 칸씩
  const [profBusy, setProfBusy] = useState<string | null>(null);
  async function aiProfile(k: "slogan" | "skills" | "motivation" | "aspiration") {
    if (prof[k].trim() && !window.confirm("지금 쓴 글을 AI 글로 바꿀까요?")) return;
    const written = order.map((pid) => {
      const c = content[pid] ?? {};
      return `## ${sources[pid]?.title}\n` + sectionsFor(variant).map((sc) => (c[sc.key] ?? "").trim() ? `${sc.label}: ${c[sc.key]}` : "").filter(Boolean).join("\n");
    }).join("\n\n");
    setProfBusy(k);
    const r = await draftProfileField(k, order, written);
    setProfBusy(null);
    if (!r.ok) { toast(`AI 가 쓰지 못했어요. 지금 글은 그대로예요 (${r.message})`); return; }
    setProf(k, r.data);
    toast("AI 가 썼어요 · 나에게 맞는 말인지 읽고 다듬어 주세요");
  }
  function profileEditor() {
    return (
      <div className="card panel resume">
        <h3 className="edit-title">{purpose === "gcam" ? "표지 · 한 학기 소개 · 회고" : "표지 · 나의 소개 · 앞으로의 방향"}</h3>
        <div className="edit-meta">{purpose === "gcam" ? "표지, 한 학기 돌아보기, 학기 전체 회고 쪽에 들어가요." : "자기소개 표지, 나의 강점과 역량, 앞으로의 방향 쪽에 들어가요."}</div>
        {PROFILE_UI[purpose].map(({ k, label, guide, ph, rows, limit }) => {
          const v = prof[k] ?? "";
          return (
            <div key={k} className="sec">
              <h4 className="sec-h">{label}
                {k === "skills" && <span className="origin-badge record">기록 키워드에서 가져옴</span>}
                {(k === "slogan" || k === "skills" || k === "motivation" || k === "aspiration") && (
                  <button className={"sec-ai" + (profBusy === k ? " busy" : "")} disabled={!!profBusy} onClick={() => aiProfile(k)}>
                    {profBusy === k ? <><Icon name="sparkle" />쓰는 중<LoadingDots /></> : <><Icon name="sparkle" />{v.trim() ? "AI로 다시 쓰기" : "AI로 쓰기"}</>}
                  </button>
                )}
                {(k === "motivation" || k === "aspiration" || k === "growth") && !v.trim() && <button className="sec-rec" onClick={() => fillProfile(k)} title="기록 원문에서 맞는 문장을 옮겨 와요">기록 문장 넣기</button>}
              </h4>
              {guide && <div className="g">{guide}</div>}
              <div className="ta">
                {rows ? (
                  <>
                    <textarea rows={rows} value={v} maxLength={limit} placeholder={ph} onChange={(e) => setProf(k, e.target.value)} />
                    {limit && <span className="cnt">{v.length} / {limit}</span>}
                  </>
                ) : <input value={v} maxLength={limit} placeholder={ph} onChange={(e) => setProf(k, e.target.value)} />}
              </div>
            </div>
          );
        })}
        <PinEditor purpose={purpose} pins={prof.photos ?? []} projects={order.filter((p) => sources[p]).map((p) => ({ id: p, title: sources[p].title }))} files={filesOf}
          onChange={setPins}
          onUploaded={(add) => { setPins([...(add.some((x) => x.at === "cover") ? (profRef.current.photos ?? []).filter((x) => x.at !== "cover") : (profRef.current.photos ?? [])), ...add.slice(add[0]?.at === "cover" ? -1 : 0)]); toast(`사진 ${add.length}장을 올려 넣었어요`); }} />
      </div>
    );
  }

  /** 항목 하나: 제목 · 출처 배지 · 다시 채우기 · 안내 · 입력칸 · 분량 · (비었으면) 추가 확인 필요 */
  function sectionEditor(pid: string, base: SectionDef) {
    // 유형별 칸 이름·안내 (D144). 저장 키는 그대로
    const sec = { ...base, ...PURPOSE_LABEL[purpose][base.key] };
    const c = content[pid], v = c?.[sec.key] ?? "", origin = c?._src?.[sec.key];
    const over = v.length > sec.soft;
    const common = {
      value: v,
      maxLength: MAX,
      placeholder: "짧게 직접 적어 보세요.",
      "aria-label": sec.label,
    };
    return (
      <div key={sec.key} className={"sec" + (v.trim() ? "" : " need")}>
        <h4 className="sec-h">
          {sec.no ? <span className="sec-no">{sec.no}</span> : <span className="sec-no sub" aria-hidden="true">·</span>}{sec.label}
          {/* 출처는 작은 글씨로 (어디서 온 글인지는 신뢰의 근거라 지우지 않는다, D006·D047) */}
          {origin ? <OriginBadge origin={origin} quiet />
            : v.trim() ? <span className="origin-badge quiet saved" title="이전에 저장한 글이에요.">저장된 글</span>
            : <span className="origin-badge need">비어 있음</span>}
          {/* 이 칸만 AI 로 다시 쓰기 (D111). 전에는 기록 원문 발췌로 바꾸는 새로고침 아이콘이라 AI 글이 발췌로 바뀌어 헷갈렸다 */}
          <button className={"sec-ai" + (secBusy === pid + ":" + sec.key ? " busy" : "")} disabled={!!secBusy || drafting} onClick={() => aiSec(pid, sec)}
            title="이 칸만 기록을 근거로 AI 가 다시 써요" aria-label={`${sec.label} AI로 다시 쓰기`}>
            {secBusy === pid + ":" + sec.key ? <><Icon name="sparkle" />쓰는 중<LoadingDots /></> : <><Icon name="sparkle" />{v.trim() ? "AI로 다시 쓰기" : "AI로 쓰기"}</>}
          </button>
          {!v.trim() && <button className="sec-rec" onClick={() => refillSec(pid, sec)} title="기록 원문에서 이 칸에 맞는 문장을 옮겨 와요">기록 문장 넣기</button>}
        </h4>
        <div className="g">{sec.guide}</div>
        <div className="ta">
          {sec.single
            ? <input {...common} onChange={(e) => setSec(pid, sec.key, e.target.value)} />
            : <textarea {...common} rows={sec.rows} onChange={(e) => setSec(pid, sec.key, e.target.value)} />}
          <span className={"cnt" + (over ? " soft-over" : "")}>{over ? `${v.length}자 · 권장 ${sec.soft}자` : `${v.length}자`}</span>
        </div>
        {!v.trim() && (
          <div className="need-box">
            <Icon name="info" />
            <span>기록에서 찾지 못해 비워 뒀어요. 한두 문장 직접 적거나, <Link href={`/projects/${pid}`}>프로젝트</Link>에 관련 기록을 더해 주세요.</span>
          </div>
        )}
      </div>
    );
  }

  /** 증빙자료 고르기 (상세형 7번 · 간단형 오른쪽) */

  /** 간단형 1번: 프로젝트 정보 (이름·기간은 프로젝트에서, 대표 이미지는 사진 자료에서) */
  function infoBlock(pid: string) {
    const s = sources[pid], photos = photoFiles(filesOf[pid] ?? []), cover = content[pid]?.cover ?? "";
    return (
      <div className="sec info-sec">
        <h4 className="sec-h">{purpose === "gcam" ? "프로젝트 정보 · 대표 이미지" : "프로젝트 정보 · 대표 결과물 이미지"}</h4>
        <div className="g">{purpose === "gcam" ? "대표 이미지는 이 활동 쪽의 왼쪽 패널과 표지에 들어가요." : "대표 이미지는 사례 첫머리에 크게 들어가요. 완성된 결과물·화면 사진이 좋아요."}</div>
        <div className="info-grid">
          <div className="cover-box">
            {cover ? <CoverImage recordId={cover} alt={`${s.title} 대표 이미지`} className="cover-img" /> : <div className="cover-img cover-ph">{photos.length ? "대표 이미지 없음" : "사진 자료가 없어요"}</div>}
            {photos.length > 0 ? (
              <select value={cover} onChange={(e) => setField(pid, { cover: e.target.value })} aria-label="대표 이미지 고르기">
                <option value="">대표 이미지 쓰지 않기</option>
                {photos.map((f) => <option key={f.id} value={f.id}>{f.title}</option>)}
              </select>
            ) : <small className="hint">프로젝트 관리에서 사진을 올리면 대표 이미지로 쓸 수 있어요.</small>}
          </div>
          <dl className="info-dl">
            <dt>프로젝트명</dt><dd>{s.title}</dd>
            <dt>활동 기간</dt><dd>{period(s)}</dd>
          </dl>
        </div>
      </div>
    );
  }

  function step3Project() {
    const head = (
      <div className="page-head">
        <div><h1 className="title">{PURPOSE_INFO[purpose].full}</h1><p className="subtitle">{PURPOSE_INFO[purpose].desc} · RE:Cord가 채운 초안을 읽고 내 말로 고친 뒤 미리보기로 확인하세요.</p></div>
        <div className="head-tools">
          <Segmented label="포트폴리오 유형" value={variant} onChange={setVariant}
            options={[{ value: "detailed", label: PURPOSE_INFO.gcam.label }, { value: "simple", label: PURPOSE_INFO.career.label }]} />
          {saveBadge}
          <button className="btn primary" onClick={() => setPreview(true)}><Icon name="eye" /> 미리보기</button>
        </div>
      </div>
    );
    const notes = (
      <>
        {gone > 0 && (
          <div className="pf-note" role="status">
            <Icon name="info" />
            <span>초안에 담았던 프로젝트 <b>{gone}개</b>가 지워져서 초안에서 뺐어요.</span>
            <button className="pf-note-x" aria-label="안내 닫기" onClick={() => setGone(0)}><Icon name="x" /></button>
          </div>
        )}
        {stalled.length > 0 && !progress && (
          <div className="pf-note warm" role="status">
            <Icon name="sparkle" />
            <span>AI 초안을 쓰다 멈춘 프로젝트가 <b>{stalled.length}개</b> 있어요. 지금은 기록 문장으로 채워 둔 상태예요.</span>
            <button className="btn sm" onClick={() => setStalled([])}>이대로 둘게요</button>
            <button className="btn sm primary" onClick={() => void resumeStalled()}>마저 쓰기</button>
          </div>
        )}
      </>
    );
    if (cur === PROFILE || !sources[cur]) {
      return (
        <>
          {head}
          {notes}
          <div className="draft-grid">
            {orderList()}
            {profileEditor()}
            <div className="col-right" />
          </div>
        </>
      );
    }
    const s = sources[cur], c = content[cur], pos = order.indexOf(cur);
    const secs = sectionsFor(variant);
    // 거캠용은 문서와 같은 6단계 제목을 칸 위에 보여 준다
    const stageAt = (k: SecKey) => (purpose === "gcam" ? GCAM_STAGES.find((st) => st.keys[0] === k) : undefined);
    return (
      <>
        {head}
        {notes}
        <div className="draft-grid">
          {orderList()}
          <div className={"card panel edit-card" + (flash ? " flash" : "")}>
            {/* 전체 초안 다시 만들기: 이 프로젝트 칸 전부를 새로 쓰는 버튼이라 카드 오른쪽 위에 (D117) */}
            <div className="edit-head">
              <div>
                <h3 className="edit-title"><span className="ord-no">{pad(pos + 1)}</span>{s.title}</h3>
                <div className="edit-meta">{period(s)} · <b className="ord-pos">{PURPOSE_INFO[purpose].label} · {pos + 1}/{order.length}번째 {purpose === "gcam" ? "활동" : "사례"}</b></div>
              </div>
              <button className="btn sm edit-redraft" disabled={drafting} onClick={() => redraft(cur)}>
                {drafting ? <><Icon name="sparkle" />새 초안을 쓰는 중<LoadingDots /></> : <><Icon name="sparkle" />전체 초안 다시 만들기</>}
              </button>
            </div>
            {changed(cur) && (
              <div className="pf-changed" role="status">
                <span className="pf-changed-ico" aria-hidden="true"><Icon name="refresh" /></span>
                <div className="pf-changed-t">
                  <b>초안을 만든 뒤 이 프로젝트 기록이 바뀌었어요</b>
                  <small>지금 글은 그대로예요. 바뀐 기록으로 다시 쓰면 직접 고친 칸은 남겨 둬요.</small>
                </div>
                <div className="pf-changed-a">
                  <button className="btn sm" onClick={() => keepBasis(cur)}>그대로 둘게요</button>
                  <button className="btn sm primary" disabled={drafting} onClick={() => redraft(cur)}>{drafting ? <>쓰는 중<LoadingDots /></> : "바뀐 기록으로 다시 쓰기"}</button>
                </div>
              </div>
            )}
            {legacy.has(cur) && (
              <div className="need-box" style={{ marginBottom: 8 }}>
                <span><b>예전에 만든 초안이에요.</b> 지금 구성(상세형 목표·의사결정, 간단형 배운 점 등)으로 기록을 더 활용하려면 <b>전체 초안 다시 만들기</b>를 눌러 주세요. 직접 고친 항목은 그대로 둬요.</span>
              </div>
            )}
            {purpose === "career" && (
              <label className={"feat-toggle" + (c?.featured ? " on" : "")}>
                <input type="checkbox" checked={!!c?.featured} onChange={() => setField(cur, { featured: !c?.featured })} />
                <b>대표 프로젝트</b><small>표지의 대표 프로젝트 · 역량 표의 첫 근거로 써요</small>
              </label>
            )}
            {infoBlock(cur)}
            {secs.map((sec) => {
              const st = stageAt(sec.key);
              return (
                <div key={sec.key}>
                  {st && <div className="stage-h"><span>{st.no}</span>{st.title}</div>}
                  {sectionEditor(cur, sec)}
                </div>
              );
            })}
            {prompts([["portfolio-project", [s]]], true)}
          </div>
          <div className="col-right"><div className="card panel">
            <ResultPanel pid={cur} files={filesOf[cur] ?? []} chosen={content[cur]?.evidence ?? []}
              onToggle={(fid) => { const ch = content[cur]?.evidence ?? []; setField(cur, { evidence: ch.includes(fid) ? ch.filter((x) => x !== fid) : [...ch, fid] }); }}
              onView={(fid) => { const r = s.records.find((x) => x.id === fid); if (r) setViewRecord({ title: r.title, text: r.text }); }} />
            <EvidenceEditor pid={cur} purpose={purpose} files={filesOf[cur] ?? []} content={c} projectTitle={s.title} onChange={(patch) => setField(cur, patch)}
              onAdd={(ids) => {
                // 업로드를 기다리는 동안 다른 칸을 고쳤을 수 있어 최신 내용(contentRef)에 더한다
                const latest = contentRef.current, pc = latest[cur] ?? {};
                putContent({ ...latest, [cur]: { ...pc, evidence: [...(pc.evidence ?? []), ...ids.filter((x) => !(pc.evidence ?? []).includes(x))] } });
                toast(`사진 ${ids.length}장을 올려 문서에 넣었어요 · 위치와 캡션을 정해 주세요`);
              }} />
          </div></div>
        </div>
      </>
    );
  }

  // ───── 3단계 (대체서식)
  function setAltNext(next: typeof alt) { setAlt(next); queue({ alt: next }); }
  const altLimit = TEMPLATES["altform-dongguk-2027"].contentLimit ?? 100;
  /** 활동내용이 빈 행을 프로젝트 개요·기록으로 채운다 (학생이 누를 때만, 쓴 칸은 그대로) */
  // ───── 대체서식 활동내용 AI (D110): 학생이 고친 칸은 묻고 바꾼다. 실패하면 지금 글 그대로
  const [altBusy, setAltBusy] = useState<number[]>([]);
  const altRef = useRef(alt);
  useEffect(() => { altRef.current = alt; }, [alt]);
  async function aiAltRows(idx: number[]): Promise<number> {
    const rows0 = alt.rows as AltRowX[];
    const targets = idx.filter((i) => rows0[i]?.pid && sources[rows0[i].pid!]);
    if (!targets.length) return 0;
    setAltBusy((b) => [...b, ...targets]);
    const results = await Promise.all(targets.map(async (i) => ({ pid: rows0[i].pid!, r: await draftAltContent(rows0[i].pid!, altLimit) })));
    setAltBusy((b) => b.filter((x) => !targets.includes(x)));
    // 기다리는 동안 학생이 다른 칸을 고쳤을 수 있다: 최신 표에서 같은 프로젝트 행만 바꾼다
    const latest = altRef.current.rows as AltRowX[];
    let ok = 0;
    const next = latest.map((row) => {
      const hit = results.find((x) => x.pid === row.pid);
      if (!hit || !hit.r.ok) return row;
      ok++;
      return { ...row, content: hit.r.data, src: "ai" as const };
    });
    if (ok) setAltNext({ ...altRef.current, rows: next as AltRow[] });
    const err = results.find((x) => !x.r.ok);
    toast(err && !err.r.ok ? `${ok ? `${ok}개 행은 썼어요 · ` : ""}${err.r.message}` : "활동내용을 썼어요 · 기록과 다른 곳이 없는지 확인해 주세요");
    return ok;
  }
  function aiAltRow(i: number) {
    const row = (alt.rows as AltRowX[])[i];
    if (row?.content.trim() && row.src === "edited" && !window.confirm("직접 고친 활동내용을 AI 글로 바꿀까요?")) return;
    void aiAltRows([i]);
  }
  function fillAlt(only?: number) {
    let n = 0;
    const rows = (alt.rows as AltRowX[]).map((r, i) => {
      if ((only !== undefined && i !== only) || r.content.trim() || !r.pid || !sources[r.pid]) return r;
      const c = altContent(sources[r.pid], altLimit);
      if (!c) return r;
      n++;
      return { ...r, content: c.text, src: c.origin };
    });
    if (!n) return toast("채울 수 있는 빈 활동내용이 없어요. 프로젝트 개요나 기록을 먼저 보완해 주세요.");
    setAltNext({ ...alt, rows: rows as AltRow[] });
    toast(`${n}개 행의 활동내용을 채웠어요 · 기관명 없이 객관적 사실만 남았는지 확인해 주세요`);
  }
  function step3Alt() {
    const t = TEMPLATES["altform-dongguk-2027"];
    const rows = alt.rows as AltRowX[];
    const fillable = rows.some((r) => r.pid && sources[r.pid] && !r.content.trim());
    return (
      <>
        <div className="page-head">
          <div><h1 className="title">{t.name}</h1><p className="subtitle">대학마다 거의 같은 공통 틀이에요 · 지원할 대학 이름과 학년도를 맨 위에 적어요.</p></div>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>{saveBadge}<button className="btn primary" onClick={() => setPreview(true)}><Icon name="eye" /> 미리보기 / 인쇄</button></div>
        </div>
        <Notice type="form" />
        <div className="draft-banner" role="note" style={{ maxWidth: 860, margin: "0 auto 10px" }}>
          <Icon name="pen" />
          <div>
            <b>프로젝트 기록으로 활동명·기간과 활동내용 초안을 채워 두었어요.</b>
            <span>활동내용은 AI 가 기록에 있는 사실만으로 {altLimit}자 안에 썼어요(칸 아래 배지로 표시). 기관명이 없고 사실과 맞는지 꼭 읽어 보세요. 활동(발행)기관·해당 페이지는 직접 확인해 적어요.</span>
          </div>
        </div>
        <div className="alt-tools" style={{ maxWidth: 860, margin: "0 auto" }}>
          <button className="btn sm" onClick={() => setStep(2)}>프로젝트 다시 고르기</button>
          {fillable && <button className="btn sm" onClick={() => fillAlt()}><Icon name="sparkle" />빈 활동내용 기록으로 채우기</button>}
        </div>
        <AltSheet alt={alt} name={userName} edit
          onHead={(k, v) => setAltNext({ ...alt, head: { ...alt.head, [k]: v } })}
          onMeta={(k, v) => setAltNext({ ...alt, [k]: v })}
          onEdu={(edu) => setAltNext({ ...alt, edu })}
          onRow={(i, k, v) => setAltNext({ ...alt, rows: rows.map((r, j) => (j === i ? { ...r, [k]: v, ...(k === "content" ? { src: "edited" } : {}) } : r)) as AltRow[] })}
          onDel={(i) => setAltNext({ ...alt, rows: alt.rows.filter((_, j) => j !== i) })}
          onAdd={() => alt.rows.length < (t.maxRows ?? 10) && setAltNext({ ...alt, rows: [...alt.rows, emptyAltRow()] })}
          onFill={(i) => fillAlt(i)}
          onAi={aiAltRow}
          aiBusy={altBusy}
          canFill={(r) => !!(r.pid && sources[r.pid])}
          onOath={(v) => setAltNext({ ...alt, oath: v })} />
        <div className="check-list" style={{ maxWidth: 860, margin: "14px auto 0" }}>
          <h5>제출 전 체크리스트</h5>
          <div className="hint" style={{ marginBottom: 8 }}>준비 상태만 직접 체크해요.</div>
          {(t.checklist ?? []).map((l, i) => (
            <label key={l}><input type="checkbox" checked={!!alt.checklist[i]} onChange={(e) => { const c = [...alt.checklist]; c[i] = e.target.checked; setAltNext({ ...alt, checklist: c }); }} />{l}</label>
          ))}
        </div>
        <div style={{ maxWidth: 860, margin: "0 auto" }}>{prompts([["altform-dongguk-2027", order.map((p) => sources[p])]])}</div>
      </>
    );
  }

  // ───── 미리보기 · 인쇄
  // PDF 저장: 미리보기와 같은 문서를 .app 밖(#rc-print)에 같은 상태로 그려 둔 것을 인쇄한다 (D010).
  // 지금 화면의 편집 상태를 그대로 쓰므로 저장 전이라도 최신 글이 나간다. 저장도 바로 요청해 둔다.
  async function printNow() {
    if (printing) return;
    setPrinting(true);
    void flush();
    try {
      await waitForPrintAssets();
      document.body.classList.add("rc-printing");
      const done = () => { document.body.classList.remove("rc-printing"); window.removeEventListener("afterprint", done); };
      window.addEventListener("afterprint", done);
      window.print();
    } finally {
      setPrinting(false);
    }
  }
  const isAlt = tpl.type === "altform";
  const docProps = { name: userName, profile: prof, order, sources, files: filesOf, content, variant };
  const missing = isAlt ? [] : emptyItems(docProps);

  const L = ["유형 선택", "경험 선택", "초안 편집"];
  const canGo = (k: number) => k < 3 || (built && order.length > 0);
  return (
    <div className="page">
      <div className="pf-top">
        <div className="crumb"><b>RE:Cord</b> &nbsp;›&nbsp; 포트폴리오 만들기</div>
        <div className="stepper">
          {L.map((t, i) => {
            const k = (i + 1) as Step, cls = welcome ? (built && k < 3 ? "done" : "") : k < step ? "done" : k === step ? "cur" : "";
            return (
              <span key={t} style={{ display: "contents" }}>
                {i > 0 && <span className="step-line" />}
                <a className={"step " + cls} href={`?step=${k}`} aria-current={k === step ? "step" : undefined}
                  onClick={(e) => { e.preventDefault(); if (canGo(k)) { setWelcome(false); setStep(k); } else toast("먼저 담을 프로젝트를 골라 주세요"); }}>
                  <span className="n">{k < step ? <Icon name="check" /> : k}</span>{t}
                </a>
              </span>
            );
          })}
        </div>
        <span style={{ width: 120 }} />
      </div>

      {welcome ? (
        <ResumeCard
          template={TEMPLATES[type].name}
          variant={tpl.type === "portfolio" ? VARIANT_INFO[variant].label : null}
          titles={order.map((pid) => sources[pid].title)}
          updatedAt={initial.updated_at}
          gone={gone}
          stalled={stalled.length}
          onContinue={() => { setWelcome(false); setStep(3); }}
          onRestart={() => { setWelcome(false); setStep(1); }}
        />
      ) : <>
        {step === 1 && step1()}
        {step === 2 && step2()}
        {step === 3 && (tpl.type === "altform" ? step3Alt() : step3Project())}
      </>}
      {progressOverlay()}

      {preview && (
        <Modal title={isAlt ? "미리보기" : `미리보기 · ${PURPOSE_INFO[purpose].full} · A4 세로${pageTotal ? ` · ${pageTotal}쪽` : ""}`} wide onClose={() => setPreview(false)}>
          {/* 버튼은 맨 위에 두고, 창 안에서 스크롤해도 따라 보이게 (sticky) */}
          <div className="preview-bar no-print">
            <p>{isAlt ? "대체서식은 참고용입니다. 제출 전 해당 대학의 공식 서식·유의사항을 직접 확인하세요." : "기록과 다른 곳이 없는지 한 번 더 읽어 보세요."} 인쇄 창에서 대상을 ‘PDF로 저장’으로 고르면 파일로 저장돼요.</p>
            <div className="preview-actions">
              <button className="btn" onClick={() => setPreview(false)}>닫기</button>
              <button className="btn primary" disabled={printing} onClick={printNow}>{printing ? <><span className="spinner" />이미지·글꼴 준비 중…</> : <><Icon name="printer" /> PDF로 저장 / 인쇄</>}</button>
            </div>
          </div>
          {!isAlt && missing.length > 0 && (
            <div className="print-check no-print" role="note">
              <b><Icon name="info" /> 인쇄 전 확인 · 비어 있어 문서에서 빠진 항목 {missing.length}곳</b>
              <ul>{missing.slice(0, 6).map((m) => <li key={m}>{m}</li>)}</ul>
              {missing.length > 6 && <small>외 {missing.length - 6}곳</small>}
            </div>
          )}
          {isAlt ? <div className="doc-scroll"><AltSheet alt={alt} name={userName} edit={false} /></div>
            : <PortraitDocument {...docProps} onPages={setPageTotal} />}
        </Modal>
      )}
      {preview && isAlt && <PrintPortal page="altform"><AltSheet alt={alt} name={userName} edit={false} /></PrintPortal>}
      {viewRecord && (
        <Modal title={viewRecord.title} onClose={() => setViewRecord(null)}>
          {viewRecord.text ? <div className="note-body">{viewRecord.text}</div> : <div className="empty-note">미리볼 본문이 없는 자료예요.</div>}
          <div className="modal-actions"><button className="btn primary" onClick={() => setViewRecord(null)}>닫기</button></div>
        </Modal>
      )}
    </div>
  );
}
