"use client";

// RE:Cord 마스코트 (로그인 장면의 Cobalt Sprite, D023) 를 작은 원 안에 (D040).
// WebGL 이라 서버에서는 그리지 않는다. 그리기에 실패하면 원만 남는다.
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

const Sprite = dynamic(() => import("@/components/login/CobaltSprite"), { ssr: false });

const BG = "#14100E"; // 로그인 장면과 같은 바탕
const SPRITE = "#1D3BEF";

export function Mascot({ size = 60, mood }: { size?: number; mood?: "happy" }) {
  // 처음부터 happy 면 퍼지지 않고, 보는 중에 happy 가 되면 한 번 퍼진다 (D069)
  const prev = useRef(mood);
  const [burst, setBurst] = useState(false);
  useEffect(() => {
    if (mood === "happy" && prev.current !== "happy") setBurst(true);
    prev.current = mood;
  }, [mood]);
  return (
    // 바깥 span: 후광(::before 빛, ::after 어두운 번짐). 안쪽 core: 구슬 그림 — 가장자리를 마스크로 번지게 해 '잘린 검은 원'이 안 보이게 (D068)
    <span className={"mascot" + (mood ? " " + mood : "") + (mood === "happy" && burst ? " burst" : "")} style={{ width: size, height: size }} aria-hidden="true">
      <span className="mascot-core">
        <Sprite background={BG} spriteColor={SPRITE} scale={118} follow="page" frost={5} float={10} blink={8} advanced={{ grain: 0 }} maxDpr={2} style={{ position: "absolute", inset: 0 }} />
      </span>
    </span>
  );
}
