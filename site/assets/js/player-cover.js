// Обложка в окне плеера: два слоя -- основная картинка и «призрак» над ней.
// Программная смена трека -- кроссфейд (призрак держит старую обложку
// и растворяется), горизонтальный свайп по обложке -- сосед из очереди
// выезжает сбоку: влево -- следующий трек, вправо -- предыдущий.
// Доведенный жест запускает трек, короткий или медленный -- возвращается.

const SIZE = 224;
const THRESHOLD = 56;
const DURATION = 300;
const EASING = "cubic-bezier(.2, .7, .25, 1)";

export function createCover(box, img, options) {
  const getNeighbor = options.getNeighbor;
  const onAdvance = options.onAdvance;
  // вертикальный жест вниз завершает свайп-сценарий: колбэк решает,
  // что с ним делать (player.js сворачивает окно на мобильной ветке)
  const onSwipeDown = options.onSwipeDown;
  const fallbackCover = options.fallbackCover;

  const ghost = document.createElement("img");
  ghost.className = "player-cover-ghost";
  ghost.alt = "";
  ghost.draggable = false;
  box.appendChild(ghost);
  img.draggable = false;

  let mode = "idle"; // idle | drag | settle
  let dir = 0;
  let startX = 0;
  let startY = 0;
  let startT = 0;
  let dx = 0;
  let pid = 0;
  let neighbor = null;
  let neighborCover = "";
  let pending = null;
  let timer = null;
  let vertical = false;

  function reducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function clearMotion() {
    img.style.transition = "";
    img.style.transform = "";
    ghost.style.transition = "";
    ghost.style.transform = "";
  }

  function hideGhost() {
    ghost.classList.remove("show");
  }

  function offsetFor(d) {
    return d > 0 ? SIZE : -SIZE;
  }

  function rubber(raw) {
    const a = Math.abs(raw);
    const capped = Math.min(a, SIZE) + (a > SIZE ? (a - SIZE) * 0.3 : 0);
    return raw < 0 ? -capped : capped;
  }

  // смена обложки извне: мгновенно (первая отрисовка) или кроссфейдом;
  // посреди жеста новая обложка откладывается до его развязки
  function set(src, instant) {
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

  function crossfade(src) {
    if (reducedMotion()) {
      img.src = src;
      return;
    }
    clearTimeout(timer);
    ghost.src = img.getAttribute("src");
    ghost.classList.add("show");
    void ghost.offsetWidth;
    ghost.style.transition = "opacity 260ms ease-out";
    ghost.style.opacity = "0";
    img.src = src;
    timer = setTimeout(function () {
      timer = null;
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
      // вертикальная ось -- не свайп-смена трека: вниз больше 40px
      // сворачивает окно, вверх -- жест просто умирает
      if (Math.abs(dy) > Math.abs(raw)) vertical = true;
    }
    if (vertical) {
      if (dy > 40 && dy > Math.abs(raw) * 1.4 && onSwipeDown && event.pointerType === "touch") {
        mode = "idle";
        vertical = false;
        onSwipeDown();
      }
      return;
    }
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
    const commit = neighbor && (Math.abs(dx) >= THRESHOLD || (Math.abs(dx) >= 20 && elapsed < 220));
    settle(commit);
  });

  box.addEventListener("pointercancel", function (event) {
    if (mode !== "drag" || event.pointerId !== pid) return;
    settle(false);
  });

  function settle(commit) {
    mode = "settle";
    box.classList.remove("grabbing");
    if (!neighbor) {
      mode = "idle";
      return;
    }
    if (reducedMotion()) {
      clearMotion();
      hideGhost();
      mode = "idle";
      if (commit) onAdvance(dir, neighbor);
      return;
    }
    clearTimeout(timer);
    img.style.transition = "transform " + DURATION + "ms " + EASING;
    ghost.style.transition = "transform " + DURATION + "ms " + EASING;
    if (commit) {
      img.style.transform = "translateX(" + (dir > 0 ? -SIZE : SIZE) + "px)";
      ghost.style.transform = "translateX(0px)";
      timer = setTimeout(function () {
        timer = null;
        clearMotion();
        // призрак стоит точно на месте соседа: подмена src не видна
        img.src = pending || neighborCover;
        pending = null;
        hideGhost();
        mode = "idle";
      }, DURATION + 60);
      // трек запускается сразу: название, очередь и звук меняются
      // параллельно с догорающим жестом
      onAdvance(dir, neighbor);
    } else {
      img.style.transform = "translateX(0px)";
      ghost.style.transform = "translateX(" + offsetFor(dir) + "px)";
      timer = setTimeout(function () {
        timer = null;
        clearMotion();
        hideGhost();
        mode = "idle";
        if (pending) {
          const src = pending;
          pending = null;
          crossfade(src);
        }
      }, DURATION + 60);
    }
  }

  return { set: set };
}
