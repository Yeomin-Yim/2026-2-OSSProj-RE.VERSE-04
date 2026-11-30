"use client";

// RE:Cord 마스코트 (로그인 장면의 Cobalt Sprite, D023) 를 작은 원 안에 (D040).
// WebGL 이라 서버에서는 그리지 않는다. 그리기에 실패하면 원만 남는다.
//
// 공통 틀 (D087): 프로젝트를 옮기면 오른쪽 칸이 통째로 새로 그려져서 로봇 그림(WebGL)도 매번 새로 만들어져 깜빡였다.
// 이제 그림은 레이아웃의 MascotHost 가 한 번만 만들고, 각 Mascot 자리는 그 그림을 자기 안으로 '옮겨 담기'만 한다.
// 옛 자리가 사라지고 새 자리가 생기는 것이 한 번의 화면 갱신 안에서 일어나므로 그림이 비는 순간이 없다.
import dynamic from "next/dynamic";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const Sprite = dynamic(() => import("@/components/login/CobaltSprite"), { ssr: false });

const BG = "#14100E"; // 로그인 장면과 같은 바탕
const SPRITE = "#1D3BEF";

function SpriteArt() {
  return <Sprite background={BG} spriteColor={SPRITE} scale={118} follow="page" frost={5} float={10} blink={8} advanced={{ grain: 0 }} maxDpr={2} style={{ position: "absolute", inset: 0 }} />;
}

/** 공통 틀이 들고 있는 그림 상자. 없으면(공통 틀 밖) 자리마다 따로 그린다 */
const HostCtx = createContext<HTMLDivElement | null>(null);

export function MascotHost({ children }: { children: React.ReactNode }) {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = document.createElement("div");
    el.className = "mascot-art";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 브라우저에서만 만드는 DOM 상자
    setBox(el);
  }, []);
  return (
    <HostCtx.Provider value={box}>
      {children}
      {box && createPortal(<SpriteArt />, box)}
    </HostCtx.Provider>
  );
}

export function Mascot({ size = 60, mood }: { size?: number; mood?: "happy" }) {
  const box = useContext(HostCtx);
  const core = useRef<HTMLSpanElement>(null);
  // 처음부터 happy 면 퍼지지 않고, 보는 중에 happy 가 되면 한 번 퍼진다 (D069)
  const prev = useRef(mood);
  const [burst, setBurst] = useState(false);
  useEffect(() => {
    if (mood === "happy" && prev.current !== "happy") setBurst(true);
    prev.current = mood;
  }, [mood]);
  // 공통 그림을 이 자리로 옮겨 담는다. 떠날 때는 아직 내 안에 있을 때만 뺀다(새 자리가 먼저 가져갔으면 그대로)
  useLayoutEffect(() => {
    const host = core.current;
    if (!box || !host) return;
    host.appendChild(box);
    return () => { if (box.parentNode === host) host.removeChild(box); };
  }, [box]);
  return (
    // 바깥 span: 후광(::before 빛, ::after 어두운 번짐). 안쪽 core: 구슬 그림 — 가장자리를 마스크로 번지게 해 '잘린 검은 원'이 안 보이게 (D068)
    <span className={"mascot" + (mood ? " " + mood : "") + (mood === "happy" && burst ? " burst" : "")} style={{ width: size, height: size }} aria-hidden="true">
      <span className="mascot-core" ref={core}>
        {!box && <SpriteArt />}
      </span>
    </span>
  );
}
