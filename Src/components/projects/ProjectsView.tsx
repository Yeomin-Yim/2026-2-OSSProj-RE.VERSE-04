"use client";

// 프로젝트 관리 화면 (프로토타입 #/projects 와 같은 3단 구성)
//   왼쪽: 프로젝트 목록 · 가운데: 선택한 프로젝트의 탭 · 오른쪽: 마스코트 제안 + 포트폴리오에 필요한 것
//   가운데는 D040 이전 탭 화면으로 되돌림 (D056, 사람 지시). 오른쪽 마스코트는 유지

import { useEffect, useState, useTransition } from "react";
import { moveRecord } from "@/app/(app)/projects/actions";
import { useToast } from "@/components/ui/Toast";
import { noteDate } from "@/components/explore/NoteDock";
import type { GraphNote } from "@/lib/server/student/notes";
import Link, { useLinkStatus } from "next/link";
import { Icon } from "@/components/ui/Icon";
import { AddNoteModal, type AddKind } from "./AddNoteModal";
import { NoteList } from "./NoteList";
import { OverviewTab } from "./OverviewTab";
import { ProjectModal } from "./ProjectModal";
import { RightPanel } from "./RightPanel";
import { dragState, MOVE_FAILED, NOTE_MIME, type DraggedNote } from "./dragNote";
import { STATUS_LABEL, ym } from "./format";
import { orderProjects } from "@/lib/core/projects/order";
import type { AiOverview, Checks, Guide, Overview, ProjectRow, RecordView, TabKey, TagInfo } from "./types";
import type { TagEdit } from "@/lib/core/projects/tagEdits";

interface Props {
  projects: ProjectRow[];
  project: ProjectRow;
  records: RecordView[];
  overview: Overview;
  aiOverview: AiOverview | null;
  checks: Checks;
  guides: Guide[];
  projectTags: { code: string; count: number }[];
  tagInfo: TagInfo;
  /** 학생이 빼고 넣은 프로젝트 태그 (D072) */
  tagEdits: TagEdit[];
  /** 화면 개요가 학생이 저장한 것인지 AI 초안인지 (D084) */
  overviewSource: "student" | "ai" | null;
  /** AI 개요를 만든 뒤 바뀐 자료 수 (D085) */
  overviewChanged: number;
  tagSuggestions: string[];
  userName: string;
  graphNotes: GraphNote[];
  initialTab?: TabKey;
  /** 검색 결과에서 왔으면 이 자료 창을 바로 연다 (?record=, D034) */
  openRecord?: string;
}



export function ProjectsView(props: Props) {
  // 목록: 팀·개인주제 프로젝트(최근 순) 위, 과목·일반 활동은 아래에 접어 둔다 (판단기록 D24)
  const groups = orderProjects(props.projects);
  const [showOther, setShowOther] = useState(() => groups.other.some((p) => p.id === props.project.id));
  // 다른 프로젝트를 누르면 새 화면이 올 때까지(약 1초) 목록 선택을 먼저 옮기고, 지금 화면은 살짝 흐리게 둔다.
  // 로딩 장면은 띄우지 않는다(D036). 새 화면은 key 가 바뀌어 새로 그려지므로 이 값은 저절로 비워진다 (D065)
  const [switching, setSwitching] = useState<ProjectRow | null>(null);
  const go = (p: ProjectRow) => (e: React.MouseEvent) => {
    if (p.id === props.project.id || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    setSwitching(p);
  };
  const selId = switching?.id ?? props.project.id;

  // 자료를 끌어 프로젝트 위에 놓으면 그 프로젝트로 옮긴다 (D066). 지금 프로젝트에는 놓을 수 없다
  const toast = useToast();
  const [, startMove] = useTransition();
  const [dropId, setDropId] = useState<string | null>(null);
  const drop = (p: ProjectRow) => ({
    onDragOver: (e: React.DragEvent) => {
      if (p.id === props.project.id || !e.dataTransfer.types.includes(NOTE_MIME)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (dropId !== p.id) setDropId(p.id);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropId((d) => (d === p.id ? null : d));
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDropId(null);
      const raw = e.dataTransfer.getData(NOTE_MIME);
      if (!raw || p.id === props.project.id) return;
      const note = JSON.parse(raw) as DraggedNote;
      dragState.dropped = true; // 진짜 프로젝트에 놓였다 (끝날 때 이 값으로 줄을 숨긴다)
      startMove(async () => {
        const fail = () => window.dispatchEvent(new CustomEvent(MOVE_FAILED, { detail: note.id }));
        try {
          const r = await moveRecord(note.id, p.id);
          if (r.ok) toast(`'${note.title}'을(를) ${p.title}(으)로 옮겼어요`);
          else { fail(); toast(r.message); }
        } catch {
          fail();
          toast("옮기지 못했어요. 잠시 후 다시 시도해 주세요.");
        }
      });
    },
  });
  const dropClass = (p: ProjectRow) => (p.id === props.project.id ? "" : " drop-ok") + (dropId === p.id ? " drop-on" : "");
  // 오른쪽 클릭 → 수정 · 삭제 (D095)
  const [ctx, setCtx] = useState<{ p: ProjectRow; x: number; y: number } | null>(null);
  const [ctxModal, setCtxModal] = useState<{ p: ProjectRow; del: boolean } | null>(null);
  const onCtx = (p: ProjectRow) => (e: React.MouseEvent) => {
    e.preventDefault();
    setCtx({ p, x: Math.min(e.clientX, window.innerWidth - 160), y: Math.min(e.clientY, window.innerHeight - 100) });
  };
  useEffect(() => {
    if (!ctx) return;
    const close = () => setCtx(null);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("pointerdown", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("scroll", close, true); window.removeEventListener("keydown", key); };
  }, [ctx]);
  const item = (p: ProjectRow) => (
    <Link key={p.id} href={`/projects/${p.id}`} onClick={go(p)} onContextMenu={onCtx(p)} {...drop(p)} className={"proj-item" + (p.id === selId ? " sel" : "") + dropClass(p)}>
      <ProjItemBody p={p} />
    </Link>
  );
  const { projects, project, records, overview } = props;
  const [tab, setTab] = useState<TabKey>(props.openRecord ? "files" : props.initialTab ?? "files");
  // 연결 그래프에서 이 프로젝트에 연결한 노트 (graph_notes)
  const gnotesOf = (pid: string) => props.graphNotes.filter((n) => n.project_ids.includes(pid));
  const myNotes = [...gnotesOf(project.id)].sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
  // 이 프로젝트의 흐름(자료→개요→결과) 뒤에 다른 프로젝트와의 관계(연결 노트) (D062)
  const TABS: [TabKey, string][] = [["files", "자료"], ["overview", "개요"], ["result", "결과"], ["gnotes", "진로탐색 노트" + (myNotes.length ? " " + myNotes.length : "")]];
  const [modal, setModal] = useState<"new" | "edit" | "note" | null>(null);
  const [addKind, setAddKind] = useState<AddKind>("file");
  const openAdd = (kind: AddKind) => { setAddKind(kind); setModal("note"); };

  const oldestFirst = [...records].reverse();

  const noteList = (list: RecordView[], empty: string, openId?: string) => (
    <NoteList records={list} empty={empty} userName={props.userName} tagInfo={props.tagInfo} projects={projects} openId={openId} />
  );

  // 바깥 .page 와 머리('프로젝트 관리')는 projects/layout.tsx 에 있다 (D032)
  return (
    <>
      <div className="proj-grid">
        {/* 왼쪽: 프로젝트 목록 */}
        <div className="card panel">
          <div className="proj-list-head">
            <h2>프로젝트 목록</h2>
            <span className="count">{projects.length}</span>
          </div>
          <button className="btn primary block" onClick={() => setModal("new")}>
            <Icon name="plus" /> 새 프로젝트
          </button>
          {groups.main.map(item)}
          {groups.other.length > 0 && (
            <>
              <button type="button" className="proj-group-head" aria-expanded={showOther} onClick={() => setShowOther((v) => !v)}>
                <Icon name={showOther ? "chevD" : "chevR"} />
                과목 수업 · 일반 활동 <span className="count">{groups.other.length}</span>
              </button>
              {showOther ? groups.other.map(item) : (
                <div className="proj-group-chips">
                  {groups.other.map((p) => <Link key={p.id} href={`/projects/${p.id}`} onClick={go(p)} onContextMenu={onCtx(p)} {...drop(p)} className={"imp-chip subj" + dropClass(p)}>{p.title}</Link>)}
                </div>
              )}
            </>
          )}
        </div>

        {/* 가운데: 프로젝트 상세. 넘어가는 동안에도 흐리게 하지 않는다 — 틀은 가만히, 내용만 바뀐다 (D036 · D069) */}
        <div className="card panel proj-detail" aria-busy={!!switching}>
          <div className="detail-head">
            <div>
              <h2>{project.title}</h2>
              <div className="period">
                {ym(project.start_date)}{project.end_date ? "–" + ym(project.end_date) : ""}
              </div>
            </div>
            <button className="btn ghost" onClick={() => setModal("edit")}>수정</button>
          </div>

          <div className="tabs">
            {TABS.map(([key, label]) => (
              <button key={key} className={tab === key ? "on" : ""} onClick={() => setTab(key)}>{label}</button>
            ))}
          </div>

          {/* 탭을 바꾸면 내용이 짧게 나타난다 (key 로 새로 그림) */}
          <div key={tab} className="tab-pane">
          {tab === "files" && (
            <>
              <div className="sec-head">
                <h3>기록 자료</h3>
                <div className="sec-actions">
                  <button className="btn ghost" onClick={() => openAdd("file")}><Icon name="upload" />파일 올리기</button>
                  <button className="btn ghost" onClick={() => openAdd("memo")}><Icon name="pen" />노트 추가</button>
                  <button className="btn ghost" onClick={() => openAdd("link")}><Icon name="link" />링크 추가</button>
                </div>
              </div>
              {noteList(records, "아직 자료가 없어요.", props.openRecord)}
            </>
          )}
          {tab === "gnotes" && (
            <>
              <div className="sec-head">
                <h3>진로탐색 노트</h3>
                <Link className="btn ghost" href={`/graph?project=${project.id}`}>그래프에서 보기</Link>
              </div>
              {myNotes.length ? myNotes.map((n) => (
                <div className="note" key={n.id}>
                  <div className="ico" style={{ background: "#E9F0FB", color: "#2456A8" }}><Icon name="pen" /></div>
                  <div className="nm">
                    <b>{n.title || "제목 없음"}</b>
                    <small>{noteDate(n.updated_at)}{n.body ? " · " + n.body.slice(0, 40) + (n.body.length > 40 ? "…" : "") : ""}</small>
                  </div>
                  <Link className="btn sm" href={`/graph?note=${n.id}`}>열기</Link>
                </div>
              )) : (
                <div className="empty-note">아직 진로탐색 노트가 없어요.<br />연결 그래프 › 진로 탐색에서 <b>+ 진로탐색 노트 추가</b>로 계획이나 알아볼 것을 자유롭게 적어 봐요.</div>
              )}
            </>
          )}
          {tab === "overview" && <OverviewTab projectId={project.id} overview={overview} ai={props.aiOverview} records={records} source={props.overviewSource} changed={props.overviewChanged} />}
          {tab === "result" && (
            <>
              {/* 위: 이 프로젝트가 무엇이었는지 한 단락 (사람 지시, D087). 개요의 '활동' > 프로젝트 주제. 결과 문장은 한 줄 덧붙임 */}
              <div className="res-about">
                <span className="res-about-k">이 프로젝트</span>
                {overview.activity.trim() || project.topic?.trim() ? (
                  <p>{overview.activity.trim() || project.topic}</p>
                ) : (
                  <p className="res-about-empty">개요 탭에서 한 줄 설명을 정리하면 여기에 보여요.</p>
                )}
                {overview.result.trim() && <p className="res-about-res"><b>결과</b>{overview.result}</p>}
              </div>
              {noteList(
                oldestFirst.filter((r) => r.is_result),
                '결과물로 표시된 자료가 없어요. 자료 옆 ⋮ 메뉴에서 "결과물로 표시"할 수 있어요.',
              )}
            </>
          )}
          </div>
        </div>

        {/* 오른쪽: 보완 제안 · 기록 확인 */}
        <div className="col-right">
          <RightPanel
            key={project.id}
            project={project}
            records={records}
            checks={props.checks}
            guides={props.guides}
            overview={overview}
            projectTags={props.projectTags}
            tagInfo={props.tagInfo}
            tagEdits={props.tagEdits}
            tagSuggestions={props.tagSuggestions}
            onShowOverview={() => setTab("overview")}
            overviewChanged={props.overviewChanged}
            onEditProject={() => setModal("edit")}
            onAddNote={() => openAdd("file")}
            classLike={!groups.main.some((p) => p.id === project.id)}
            switchingTo={switching?.title ?? null}
            onShowFiles={() => setTab("files")}
            onShowResult={() => setTab("result")}
          />
        </div>
      </div>

      {modal === "new" && <ProjectModal onClose={() => setModal(null)} />}
      {ctx && (
        <div className="ctx-menu" role="menu" style={{ left: ctx.x, top: ctx.y }} onPointerDown={(e) => e.stopPropagation()}>
          <div className="ctx-title">{ctx.p.title}</div>
          <button type="button" role="menuitem" onClick={() => { setCtxModal({ p: ctx.p, del: false }); setCtx(null); }}><Icon name="pen" />수정</button>
          <button type="button" role="menuitem" className="danger" onClick={() => { setCtxModal({ p: ctx.p, del: true }); setCtx(null); }}><Icon name="trash" />삭제</button>
        </div>
      )}
      {ctxModal && <ProjectModal key={ctxModal.p.id + ctxModal.del} project={ctxModal.p} others={projects.filter((x) => x.id !== ctxModal.p.id)} startDelete={ctxModal.del} onClose={() => setCtxModal(null)} />}
      {modal === "edit" && <ProjectModal project={project} others={projects.filter((p) => p.id !== project.id)} onClose={() => setModal(null)} />}
      {modal === "note" && <AddNoteModal projectId={project.id} initialKind={addKind} onClose={() => setModal(null)} />}
    </>
  );
}

/**
 * 프로젝트 목록 한 줄의 내용. 다른 프로젝트로 옮길 때는 로딩 장면 없이 지금 화면이 남아 있다가 바뀌므로 (D036),
 * 누른 줄을 바로 선택된 모양으로 바꿔 눌렸다는 것만 알린다 (모션 없음).
 */
function ProjItemBody({ p }: { p: ProjectRow }) {
  const { pending } = useLinkStatus();
  return (
    <>
      {pending && <span className="proj-item-pending" aria-hidden="true" />}
      <span>
        <b>{p.title}</b>
        {/* 조각 단위로만 줄바꿈: "자 / 료 9" 처럼 글자 중간에서 끊기지 않게 (D052) */}
        <small className="proj-meta">{p.end_date || p.start_date ? <span>{`${ym(p.start_date)}${p.end_date ? "–" + ym(p.end_date) : ""}`} · </span> : null}<span>자료 {p.record_count}</span></small>
      </span>
      <Icon name="chevR" />
    </>
  );
}
