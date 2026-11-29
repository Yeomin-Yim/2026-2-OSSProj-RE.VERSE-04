"use client";

// 프로젝트 관리 화면 (3단 구성)
//   왼쪽: 프로젝트 목록 · 가운데: 이 프로젝트 이야기 → 자료(달별) · 오른쪽: 마스코트 제안 + 포트폴리오에 필요한 것 (D040, 탭 없음)

import { useState } from "react";
import { noteDate } from "@/components/explore/NoteDock";
import type { GraphNote } from "@/lib/server/student/notes";
import Link, { useLinkStatus } from "next/link";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { AddNoteModal, type AddKind } from "./AddNoteModal";
import { NoteList } from "./NoteList";
import { OverviewTab } from "./OverviewTab";
import { ProjectModal } from "./ProjectModal";
import { RightPanel } from "./RightPanel";
import { STATUS_LABEL, ym } from "./format";
import { orderProjects } from "@/lib/core/projects/order";
import type { AiOverview, Checks, Guide, Overview, ProjectRow, RecordView, TabKey, TagInfo } from "./types";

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
  const item = (p: ProjectRow) => (
    <Link key={p.id} href={`/projects/${p.id}`} className={"proj-item" + (p.id === props.project.id ? " sel" : "")}>
      <ProjItemBody p={p} />
    </Link>
  );
  const { projects, project, records, overview } = props;
  const toast = useToast();
  // 연결 그래프에서 이 프로젝트에 연결한 노트 (graph_notes)
  const gnotesOf = (pid: string) => props.graphNotes.filter((n) => n.project_ids.includes(pid));
  const myNotes = [...gnotesOf(project.id)].sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
  const [modal, setModal] = useState<"new" | "edit" | "note" | null>(null);
  const [addKind, setAddKind] = useState<AddKind>("file");
  const openAdd = (kind: AddKind) => { setAddKind(kind); setModal("note"); };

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
                  {groups.other.map((p) => <Link key={p.id} href={`/projects/${p.id}`} className="imp-chip subj">{p.title}</Link>)}
                </div>
              )}
            </>
          )}
        </div>

        {/* 가운데: 프로젝트 상세 */}
        <div className="card panel">
          <div className="detail-head">
            <div>
              <h2>{project.title}</h2>
              <div className="period">
                {ym(project.start_date)}{project.end_date ? "–" + ym(project.end_date) : ""}
              </div>
            </div>
            <button className="btn ghost" onClick={() => setModal("edit")}>수정</button>
          </div>

          {/* 이 프로젝트가 무엇이었는지가 먼저 (D040). 과목·일반 활동은 이야기가 비어 있으면 칸을 그리지 않는다 */}
          <OverviewTab key={project.id} projectId={project.id} overview={overview} ai={props.aiOverview} records={records}
            compact={!groups.main.some((p) => p.id === project.id)} />

          {myNotes.length > 0 && (
            <section className="gnotes-mini">
              <div className="sec-head">
                <h3>연결 노트 <span className="count">{myNotes.length}</span></h3>
                <Link className="btn sm ghost" href={`/graph?project=${project.id}`}>그래프에서 보기</Link>
              </div>
              {myNotes.map((n) => (
                <Link key={n.id} className="gnote-row" href={`/graph?note=${n.id}`}>
                  <Icon name="pen" /><b>{n.title || "제목 없음"}</b><small>{noteDate(n.updated_at)}</small>
                </Link>
              ))}
            </section>
          )}

          <div className="sec-head files-head">
            <h3>자료 <span className="count">{records.length}</span></h3>
            <div className="sec-actions">
              <button className="btn ghost" onClick={() => openAdd("file")}><Icon name="upload" />파일 올리기</button>
              <button className="btn ghost" onClick={() => openAdd("link")}>링크 · 메모</button>
            </div>
          </div>
          {noteList(records, "아직 자료가 없어요. 파일이나 메모를 올리면 여기에 모여요.", props.openRecord)}
        </div>

        {/* 오른쪽: 보완 제안 · 기록 확인 */}
        <div className="col-right">
          <RightPanel
            key={project.id}
            project={project}
            records={records}
            checks={props.checks}
            guides={props.guides}
            onEditProject={() => setModal("edit")}
            onAddNote={() => openAdd("file")}
            classLike={!groups.main.some((p) => p.id === project.id)}
            onShowFiles={() => { document.querySelector(".files-head")?.scrollIntoView({ behavior: "smooth", block: "start" }); toast("사진·파일·링크 자료가 있으면 증빙으로 확인돼요"); }}
          />
        </div>
      </div>

      {modal === "new" && <ProjectModal onClose={() => setModal(null)} />}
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
