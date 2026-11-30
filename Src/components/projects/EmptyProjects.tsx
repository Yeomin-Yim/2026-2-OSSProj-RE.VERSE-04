"use client";

import { useState } from "react";
import { ImportModal } from "@/components/gcam-import/ImportModal";
import { Icon } from "@/components/ui/Icon";
import { Mascot } from "@/components/ui/Mascot";
import { ProjectModal } from "./ProjectModal";

/**
 * 프로젝트가 하나도 없을 때 = 가입 직후 첫 화면 (판단기록 D24 → D042).
 * 학생이 할 일은 하나: 거캠 회고록 PDF 넣기. 마스코트가 한 문장으로 말하고 큰 버튼 하나. 직접 만들기는 작게.
 */
const GCAM_SITE = "https://gschool-reflection.netlify.app/";

export function EmptyProjects() {
  const [open, setOpen] = useState<"new" | "import" | null>(null);

  return (
    // 바깥 .page 와 머리는 projects/layout.tsx 에 있다 (D032)
    <>
      <div className="card panel onboard2">
        <Mascot size={112} />
        <p className="onboard2-say">
          안녕! <b>거캠 회고록 PDF 하나만</b> 넣어 줘.<br />
          프로젝트 정리부터 포트폴리오 초안, 나랑 맞는 학과·직무까지 알아서 해 줄게.
        </p>
        <button className="btn primary onboard2-go" onClick={() => setOpen("import")}><Icon name="upload" /> 회고록 PDF 넣기</button>
        <p className="onboard2-fine">
          PDF는 <a href={GCAM_SITE} target="_blank" rel="noreferrer">거캐머의 하루</a>에서 학기별로 내려받을 수 있어요 ·{" "}
          <button className="link-btn" onClick={() => setOpen("new")}>프로젝트 직접 만들기</button>
        </p>
      </div>
      {open === "new" && <ProjectModal onClose={() => setOpen(null)} />}
      {open === "import" && <ImportModal myProjects={[]} onClose={() => setOpen(null)} />}
    </>
  );
}
