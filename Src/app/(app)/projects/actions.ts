"use server";

// 프로젝트 화면에서 부르는 서버 액션.
// 모두 { ok, message } 를 돌려주고, 화면은 그 message 를 알림으로 보여 준다.

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { CHECK_LABEL, type CheckKey } from "@/lib/core/index.ts";
import { getProfileName, requireUser, type Db } from "@/lib/server/auth";
import { afterRecordsChanged } from "@/lib/server/keywords/refresh";
import * as projects from "@/lib/server/projects";
import * as records from "@/lib/server/projects/records";
import * as files from "@/lib/server/projects/files";
import { fetchLinkMeta } from "@/lib/server/projects/linkMeta";
import * as overviewAi from "@/lib/server/projects/overview-ai";
import type { ActionResult } from "@/components/ui/Toast";

/** 공통 처리: 로그인 확인 → 실행 → 화면 갱신. 실패하면 이유를 message 로 돌려준다. */
async function run(
  work: (db: Db) => Promise<Omit<ActionResult, "ok">>,
  options: { regraph?: boolean } = {},
): Promise<ActionResult> {
  const { supabase, userId } = await requireUser();
  try {
    const result = await work(supabase);
    revalidatePath("/projects", "layout");
    // 키워드 갱신·연결선 재계산은 응답을 보낸 뒤에 한다 (저장이 기다리지 않도록)
    if (options.regraph) {
      after(() => afterRecordsChanged(supabase, userId));
    }
    return { ok: true, ...result };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "저장하지 못했어요." };
  }
}

// ───────── 프로젝트 ─────────

export async function createProject(input: projects.ProjectInput) {
  return run(async (db) => ({ id: await projects.createProject(db, input), message: "새 프로젝트를 만들었어요" }));
}

export async function updateProject(id: string, input: projects.ProjectInput) {
  return run(async (db) => {
    await projects.updateProject(db, id, input);
    return { message: "프로젝트를 수정했어요" };
  }, { regraph: true });
}

export async function deleteProject(id: string) {
  return run(
    async (db) => {
      await projects.deleteProject(db, id);
      return { message: "프로젝트를 삭제했어요" };
    },
    { regraph: true },
  );
}

/** 프로젝트 합치기 (D043): from → into */
export async function mergeProject(fromId: string, intoId: string) {
  return run(
    async (db) => {
      const r = await projects.mergeProject(db, fromId, intoId);
      return { message: `자료 ${r.moved}개를 '${r.into}'로 합쳤어요` };
    },
    { regraph: true },
  );
}

export async function saveOverview(projectId: string, overview: projects.Overview) {
  return run(async (db) => {
    await projects.saveOverview(db, projectId, overview);
    return { message: "개요를 저장했어요" };
  });
}

/** AI 개요 6항목 만들기. 결과는 AI 행에만 저장하고, 학생이 고른 글만 개요로 저장된다 */
export async function generateOverview(projectId: string) {
  return run(async (db) => {
    // 학생이 팀의 누구인지 알아야 팀 문서의 역할 표에서 남의 역할을 가져오지 않는다 (D084)
    const filled = await overviewAi.generateOverview(db, projectId, await getProfileName());
    return { message: filled ? `AI가 ${filled}개 항목을 정리했어요 · 근거를 확인하고 골라 주세요` : "기록에서 정리할 내용을 찾지 못했어요" };
  });
}

// ───────── 기록 ─────────

/** 링크 · 메모 추가 */
export async function addNote(input: { project_id: string; kind: "link" | "memo"; title: string; url: string; text: string }) {
  return run(
    async (db) => {
      // 링크는 페이지 제목·소개를 읽어 이름과 (설명이 비었으면) 분석 글로 쓴다. 학생이 적은 설명이 우선 (D071)
      if (input.kind === "link" && input.url) {
        const meta = await fetchLinkMeta(input.url);
        if (meta) {
          input = { ...input, title: meta.title || input.title, text: input.text.trim() || meta.description };
        }
      }
      await records.createRecord(db, input);
      return { message: "자료가 추가되었어요 · 기록 확인을 다시 했어요" };
    },
    { regraph: true },
  );
}

// ───────── 프로젝트 태그 편집 (D072). 저장 뒤 연결선을 다시 계산한다(키워드 AI 는 다시 돌지 않는다) ─────────

/** 태그 빼기. 그 프로젝트의 모든 기록에서 빠지고, 키워드를 다시 정리해도 돌아오지 않는다 */
export async function removeProjectTag(projectId: string, code: string) {
  return run(async (db) => {
    await projects.saveTagEdit(db, projectId, { code, removed: true });
    return { message: "" };
  }, { regraph: true });
}

/** 태그 넣기. code 는 화면이 이름으로 고른 코드(있는 태그면 그 코드, 아니면 자유 키워드) */
export async function addProjectTag(projectId: string, code: string, label: string) {
  const name = label.trim().slice(0, 30);
  if (!name) return { ok: false as const, message: "태그 이름을 적어 주세요" };
  return run(async (db) => {
    await projects.saveTagEdit(db, projectId, { code, added: true, label: name });
    return { message: "" };
  }, { regraph: true });
}

/** 빼거나 넣은 것을 없던 일로 (되돌리기 · 뺀 태그 되살리기) */
export async function undoProjectTag(projectId: string, code: string) {
  return run(async (db) => {
    await projects.saveTagEdit(db, projectId, { code, clear: true });
    return { message: "" };
  }, { regraph: true });
}

/** 보완 제안 · 기록 확인에서 짧게 적은 답. 같은 항목의 답이 이미 있으면 그 기록을 고친다. */
export async function saveAnswer(projectId: string, key: CheckKey, text: string, existingId: string | null) {
  return run(
    async (db) => {
      if (existingId) await records.updateRecordText(db, existingId, text);
      else {
        await records.createRecord(db, {
          project_id: projectId,
          kind: "memo",
          title: "답변 · " + CHECK_LABEL[key],
          text,
          answer_key: key,
          is_result: key === "result",
        });
      }
      if (key === "role" || key === "problem" || key === "process" || key === "reflection") {
        await projects.setStudentOverviewField(db, projectId, key, text);
      }
      return { message: CHECK_LABEL[key] + " 내용을 저장했어요 · 기록 확인을 다시 해요" };
    },
    { regraph: true },
  );
}

/** 기록 본문 수정. 내용이 바뀌었을 때만 새 버전이 생긴다. */
export async function editRecord(recordId: string, text: string) {
  return run(
    async (db) => {
      const version = await records.updateRecordText(db, recordId, text);
      return { message: version ? `버전 ${version}으로 저장했어요` : "바뀐 내용이 없어요" };
    },
    { regraph: true },
  );
}

export async function setResult(recordId: string, isResult: boolean) {
  return run(async (db) => {
    await records.setResult(db, recordId, isResult);
    return { message: isResult ? "결과물로 표시했어요" : "결과물 표시를 해제했어요" };
  });
}

export async function deleteRecord(recordId: string) {
  return run(
    async (db) => {
      await records.deleteRecord(db, recordId);
      return { message: "자료를 삭제했어요" };
    },
    { regraph: true },
  );
}

/** 기록을 다른 프로젝트로 옮긴다 (거캠 가져오기 뒤 잘못 묶인 노트 등) */
export async function moveRecord(recordId: string, projectId: string) {
  return run(
    async (db) => {
      await records.moveRecord(db, recordId, projectId);
      return { message: "다른 프로젝트로 옮겼어요" };
    },
    { regraph: true },
  );
}

// ───────── 파일 (파일 1개 = 노트 1개). 쓰는 순서는 lib/server/projects/README.md ─────────

/** ① 업로드 주소 받기. 화면은 uploadUrl 로 파일을 PUT 한 뒤 addFile 을 부른다 */
export async function prepareFile(fileName: string) {
  const { supabase, userId } = await requireUser();
  try {
    return { ok: true as const, ...(await files.prepareFile(supabase, userId, fileName)) };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : "업로드를 준비하지 못했어요." };
  }
}

/** ② 올린 파일로 노트 만들기. 글자 PDF·DOCX 는 글을 추출하고, 사진·스캔본은 글자를 읽는다 (D049) */
export async function addFile(input: { recordId: string; project_id: string; title: string; fileName: string }) {
  const { userId } = await requireUser();
  return run(
    async (db) => {
      const { note } = await files.addFile(db, userId, input);
      return { message: note ?? "" }; // 기본 안내 없음: ✓ 저장됨이 같은 말 (D054)
    },
    { regraph: true },
  );
}

/** 원본 파일에서 글을 다시 읽어 새 버전으로 (쪽 번호·줄 나눔이 없던 예전 PDF 용, D061) */
export async function reextractFile(recordId: string) {
  return run(
    async (db) => {
      const { version } = await files.reextract(db, recordId);
      return { message: version ? `원본에서 다시 읽었어요 (버전 ${version})` : "바뀐 내용이 없어요" };
    },
    { regraph: true },
  );
}

/** DOCX 원본을 읽기 좋은 HTML 로 (D061) */
export async function docxPreview(recordId: string) {
  const { supabase } = await requireUser();
  try {
    return { ok: true as const, html: await files.docxHtml(supabase, recordId) };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : "문서를 열지 못했어요." };
  }
}

/** 원본 파일 열기 (1분 동안 유효한 주소) */
export async function openFile(recordId: string) {
  const { supabase } = await requireUser();
  try {
    return { ok: true as const, url: await files.fileUrl(supabase, recordId) };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : "파일을 열지 못했어요." };
  }
}

/** 테스트용 전체 비우기 (D136, 임시): 내 프로젝트·기록·회고록 가져오기·올린 파일을 지운다 */
export async function clearMyProjects(): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  const { supabase, userId } = await requireUser();
  try {
    const r = await projects.clearAllProjects(supabase, userId);
    revalidatePath("/", "layout");
    after(() => afterRecordsChanged(supabase, userId));
    return { ok: true, message: `프로젝트 ${r.projects}개를 비웠어요` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "비우지 못했어요." };
  }
}
