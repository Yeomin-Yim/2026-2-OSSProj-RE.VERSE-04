"use client";

// RE:Cord 마스코트 (로그인 장면의 Cobalt Sprite, D023) 를 작은 원 안에 (D040).
// WebGL 이라 서버에서는 그리지 않는다. 그리기에 실패하면 원만 남는다.
import dynamic from "next/dynamic";

const Sprite = dynamic(() => import("@/components/login/CobaltSprite"), { ssr: false });

const BG = "#14100E"; // 로그인 장면과 같은 바탕
const SPRITE = "#1D3BEF";

export function Mascot({ size = 60, mood }: { size?: number; mood?: "happy" }) {
  return (
    <span className={"mascot" + (mood ? " " + mood : "")} style={{ width: size, height: size }} aria-hidden="true">
      <Sprite background={BG} spriteColor={SPRITE} scale={118} follow="page" frost={5} float={10} blink={8} advanced={{ grain: 0 }} maxDpr={2} style={{ position: "absolute", inset: 0 }} />
    </span>
  );
}
