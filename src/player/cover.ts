// Обложка в окне плеера: два слоя -- основная картинка и «призрак» над ней.
// Программная смена трека -- кроссфейд (призрак держит старую обложку
// и растворяется), горизонтальный свайп по обложке -- сосед из очереди
// выезжает сбоку: влево -- следующий трек, вправо -- предыдущий.
// Доведенный жест запускает трек, короткий или медленный -- возвращается.
// Вертикальный жест по обложке здесь не обрабатывается: его непрерывное
// следование за пальцем (сворачивание окна) делает shell.ts

import { COVER_DURATION, COVER_EASING, COVER_SIZE, COVER_THRESHOLD } from "../shared/constants";
import { prefersReducedMotion } from "../shared/motion";
import type { Song } from "../shared/types";

export function createCover(box: HTMLElement, img: HTMLImageElement, options: {
  fallbackCover: string;
  getNeighbor: (delta: number) => Song | null;
  onAdvance: (delta: number, song: Song, auto?: boolean) => void;
}): {
  set(src: string, instant?: boolean): void;
} {
  const getNeighbor = options.getNeighbor;
  const onAdvance = options.onAdvance;
  const fallbackCover = options.fallbackCover;

  const ghost = document.createElement("img");
  ghost.className = "player-cover-ghost";
  ghost.alt = "";
  ghost.draggable = false;
  box.appendChild(ghost);
  img.draggable = false;
  // размер обложки в css приходит переменной из src/shared/constants.ts
  box.style.setProperty("--cover-size", COVER_SIZE + "px");

  let mode: "idle" | "drag" | "settle" = "idle"; // idle | drag | settle
  let dir = 0;
  let startX = 0;
  let startY = 0;
  let startT = 0;
  let dx = 0;
  let pid = 0;
  let neighbor: Song | null = null;
  let neighborCover = "";
  let pending: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let vertical = false;

  function clearMotion(): void {
    img.style.transition = "";
    img.style.transform = "";
    ghost.style.transition = "";
    ghost.style.transform = "";
  }

  function hideGhost(): void {
    ghost.classList.remove("show");
  }

  function offsetFor(d: number): number {
    return d > 0 ? COVER_SIZE : -COVER_SIZE;
  }

  function rubber(raw: number): number {
    const a = Math.abs(raw);
    const capped = Math.min(a, COVER_SIZE) + (a > COVER_SIZE ? (a - COVER_SIZE) * 0.3 : 0);
    return raw < 0 ? -capped : capped;
  }

  // смена обложки извне: мгновенно (первая отрисовка) или кроссфейдом;
  // посреди жеста новая обложка откладывается до его развязки
  function set(src: string, instant?: boolean): void {
    if (instant) {
      img.src = src;
      hideGhost();
      return;
    }
    if (mode !== "idle") {
      pending = src;
      return;
    }
    if (src === img.getAttribute("src")) return;
    crossfade(src);
  }

  function crossfade(src: string): void {
    if (prefersReducedMotion()) {
      img.src = src;
      return;
    }
    clearTimeout(timer);
    ghost.src = img.getAttribute("src") as string;
    ghost.classList.add("show");
    void ghost.offsetWidth;
    ghost.style.transition = "opacity 260ms ease-out";
    ghost.style.opacity = "0";
    img.src = src;
    timer = setTimeout(function () {
      timer = undefined;
      hideGhost();
      ghost.style.transition = "";
      ghost.style.opacity = "";
    }, 300);
  }

  box.addEventListener("pointerdown", function (event) {
    if (mode !== "idle" || timer) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    mode = "drag";
    dir = 0;
    dx = 0;
    vertical = false;
    neighbor = null;
    pending = null;
    startX = event.clientX;
    startY = event.clientY;
    startT = performance.now();
    pid = event.pointerId;
    box.setPointerCapture(pid);
  });

  box.addEventListener("pointermove", function (event) {
    if (mode !== "drag" || event.pointerId !== pid) return;
    const raw = event.clientX - startX;
    const dy = event.clientY - startY;
    if (!dir && !vertical) {
      if (Math.abs(raw) < 8 && Math.abs(dy) < 8) return;
      // вертикальная ось -- не свайп-смена трека: жест просто умирает
      // (сворачивание окна на вертикальном свайпе живёт в shell.ts)
      if (Math.abs(dy) > Math.abs(raw)) vertical = true;
    }
    if (vertical) return;
    if (!dir) {
      // влево -- следующий трек, вправо -- предыдущий
      dir = raw < 0 ? 1 : -1;
      neighbor = getNeighbor(dir);
      if (!neighbor) {
        mode = "idle";
        return;
      }
      neighborCover = neighbor.cover || fallbackCover;
      ghost.src = neighborCover;
      ghost.classList.add("show");
      box.classList.add("grabbing");
    }
    dx = rubber(raw);
    img.style.transition = "none";
    ghost.style.transition = "none";
    img.style.transform = "translateX(" + dx + "px)";
    ghost.style.transform = "translateX(" + (offsetFor(dir) + dx) + "px)";
  });

  box.addEventListener("pointerup", function (event) {
    if (mode !== "drag" || event.pointerId !== pid) return;
    const elapsed = performance.now() - startT;
    const commit = neighbor !== null && (Math.abs(dx) >= COVER_THRESHOLD || (Math.abs(dx) >= 20 && elapsed < 220));
    settle(commit);
  });

  box.addEventListener("pointercancel", function (event) {
    if (mode !== "drag" || event.pointerId !== pid) return;
    settle(false);
  });

  function settle(commit: boolean): void {
    mode = "settle";
    box.classList.remove("grabbing");
    if (!neighbor) {
      mode = "idle";
      return;
    }
    if (prefersReducedMotion()) {
      clearMotion();
      hideGhost();
      mode = "idle";
      if (commit) onAdvance(dir, neighbor);
      return;
    }
    clearTimeout(timer);
    img.style.transition = "transform " + COVER_DURATION + "ms " + COVER_EASING;
    ghost.style.transition = "transform " + COVER_DURATION + "ms " + COVER_EASING;
    if (commit) {
      img.style.transform = "translateX(" + (dir > 0 ? -COVER_SIZE : COVER_SIZE) + "px)";
      ghost.style.transform = "translateX(0px)";
      timer = setTimeout(function () {
        timer = undefined;
        clearMotion();
        // призрак стоит точно на месте соседа: подмена src не видна
        img.src = pending || neighborCover;
        pending = null;
        hideGhost();
        mode = "idle";
      }, COVER_DURATION + 60);
      // трек запускается сразу: название, очередь и звук меняются
      // параллельно с догорающим жестом
      onAdvance(dir, neighbor);
    } else {
      img.style.transform = "translateX(0px)";
      ghost.style.transform = "translateX(" + offsetFor(dir) + "px)";
      timer = setTimeout(function () {
        timer = undefined;
        clearMotion();
        hideGhost();
        mode = "idle";
        if (pending) {
          const src = pending;
          pending = null;
          crossfade(src);
        }
      }, COVER_DURATION + 60);
    }
  }

  return { set: set };
}
