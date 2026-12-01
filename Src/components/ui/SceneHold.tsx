"use client";
// 로딩 장면 최소 노출 (판단기록 D033).
// 장면이 지워지기 직전(레이아웃 effect 정리는 DOM 에서 빠지기 전에 실행된다) 장면을 복제해
// 같은 자리에 고정해 두고, 남은 시간이 지나면 걷어 낸다. 장면 아래 내용만 가리고 머리는 보인다.
import { useLayoutEffect, useRef } from "react";
import { sceneHoldMs } from "@/lib/core/sceneHold";

let ghost: HTMLElement | null = null;
function clearGhost() {
  ghost?.remove();
  ghost = null;
}

/** 복제본의 CSS 애니메이션을 원본의 진행 시점에 맞춘다 (모션이 처음부터 다시 시작되지 않게) */
function syncAnimations(from: Element, to: Element) {
  const a = [from, ...Array.from(from.querySelectorAll("*"))];
  const b = [to, ...Array.from(to.querySelectorAll("*"))];
  a.forEach((el, i) => {
    const src = el.getAnimations?.() ?? [];
    const dst = b[i]?.getAnimations?.() ?? [];
    src.forEach((an, k) => { if (dst[k] && an.currentTime != null) dst[k].currentTime = an.currentTime; });
  });
}

export function SceneHold() {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    clearGhost(); // 새 로딩이 시작되면 이전 복제본은 치운다
    const born = performance.now();
    const anchor = ref.current;
    return () => {
      const scene = anchor?.closest<HTMLElement>(".load-scene");
      if (!scene || !scene.isConnected) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const hold = sceneHoldMs(performance.now() - born);
      if (hold < 40) return;

      // 장면만이 아니라 로딩 화면 전체(제목 줄 포함)를 덮는다 (D120): 실제 화면의 머리(포트폴리오 단계 줄 등)가
      // 로딩 머리와 높이가 달라, 장면 위로 실제 머리가 반쯤 잘려 비쳐 보였다
      const page = scene.closest<HTMLElement>(".page") ?? scene;
      const r = page.getBoundingClientRect();
      if (r.width === 0 || r.bottom < 0 || r.top > window.innerHeight) return;
      const top = Math.max(r.top, document.querySelector<HTMLElement>(".topbar")?.getBoundingClientRect().bottom ?? 0);
      const box = document.createElement("div");
      box.className = "scene-ghost";
      box.style.cssText = `position:fixed;left:${r.left}px;top:${top}px;width:${r.width}px;bottom:0;z-index:35;overflow:hidden;background:${getComputedStyle(document.body).backgroundColor || "#F4F7FC"};transition:opacity .3s ease`;
      const clone = page.cloneNode(true) as HTMLElement;
      clone.style.animation = "none"; // 이미 다 나타난 상태로
      clone.style.margin = "0";
      clone.style.marginTop = `${r.top - top}px`;
      clone.querySelectorAll<HTMLElement>("*").forEach((el) => { if (el.classList.contains("load-scene")) el.style.animation = "none"; });
      box.appendChild(clone);
      document.body.appendChild(box);
      syncAnimations(page, clone);
      ghost = box;
      window.setTimeout(() => {
        if (ghost !== box) return;
        box.style.opacity = "0";
        window.setTimeout(() => { if (ghost === box) clearGhost(); else box.remove(); }, 320);
      }, hold);
    };
  }, []);

  return <span ref={ref} hidden />;
}
