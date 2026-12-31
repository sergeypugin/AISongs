// Лента демо: автоперелистывание только при нескольких страницах;
// пауза на hover, фокус и аудио, ручное управление отключает autoplay.
import { EVENTS } from "../shared/constants";
import { prefersReducedMotion } from "../shared/motion";

(function () {
  const AUTO_SECONDS = 6;
  const RESUME_MS = 12000;
  const ribbon = document.querySelector<HTMLElement>("[data-ribbon]");
  if (!ribbon) return;

  const track = ribbon.querySelector<HTMLElement>(".ribbon-track");
  if (!track) return;
  const cards = Array.from(track.children);
  const dots = Array.from(ribbon.querySelectorAll<HTMLElement>(".ribbon-dot"));
  const prev = ribbon.querySelector<HTMLButtonElement>("[data-prev]");
  const next = ribbon.querySelector<HTMLButtonElement>("[data-next]");

  let index = 0;
  let timer: number | null = null;
  let resumeTimer: number | null = null;
  let stopped = false;
  let playing = false;
  let pointerOver = false;
  let focusInside = false;
  // кэшируем один раз при инициализации, как в исходнике
  const reducedMotion = prefersReducedMotion();

  function pages() {
    const perView = window.matchMedia("(max-width: 720px)").matches ? 1 : 3;
    return Math.max(1, cards.length - perView + 1);
  }

  function clearAuto() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  const render = () => {
    if (!cards.length) return;
    index = Math.max(0, Math.min(pages() - 1, index));
    // шаг = ширина карточки + gap 12px из blocks.css (.ribbon-track), менять синхронно
    const distance = cards[0].getBoundingClientRect().width + 12;
    track.style.transform = "translateX(" + (-index * distance) + "px)";

    dots.forEach(function (dot, dotIndex) {
      dot.classList.toggle("active", dotIndex === index);
      dot.hidden = dotIndex >= pages();
      dot.setAttribute("aria-current", dotIndex === index ? "true" : "false");
    });

    if (prev) prev.disabled = index === 0;
    if (next) next.disabled = index >= pages() - 1;
    if (pages() <= 1) clearAuto();
    else startAuto();
  };

  function go(delta: number) {
    index = Math.max(0, Math.min(pages() - 1, index + delta));
    render();
  }

  // Ручное листание откладывает автопрокрутку, но не отключает её совсем.
  function stopAuto() {
    stopped = true;
    clearAuto();
    if (resumeTimer) clearTimeout(resumeTimer);
    resumeTimer = setTimeout(function () {
      resumeTimer = null;
      stopped = false;
      startAuto();
    }, RESUME_MS);
  }

  function startAuto() {
    if (reducedMotion || stopped || playing || pointerOver || focusInside || timer || pages() <= 1) return;
    timer = setInterval(function () {
      index = index >= pages() - 1 ? 0 : index + 1;
      render();
    }, AUTO_SECONDS * 1000);
  }

  ribbon.addEventListener("pointerenter", function () {
    pointerOver = true;
    clearAuto();
  });

  ribbon.addEventListener("pointerleave", function () {
    pointerOver = false;
    startAuto();
  });

  ribbon.addEventListener("focusin", function () {
    focusInside = true;
    clearAuto();
  });

  ribbon.addEventListener("focusout", function (event) {
    if (event.relatedTarget instanceof Node && ribbon.contains(event.relatedTarget)) return;
    focusInside = false;
    startAuto();
  });

  document.addEventListener(EVENTS.audioStart, function () {
    playing = true;
    clearAuto();
  });

  document.addEventListener(EVENTS.audioStop, function () {
    playing = false;
    startAuto();
  });

  if (prev) prev.addEventListener("click", function () {
    stopAuto();
    go(-1);
  });

  if (next) next.addEventListener("click", function () {
    stopAuto();
    go(1);
  });

  dots.forEach(function (dot, dotIndex) {
    dot.addEventListener("click", function () {
      stopAuto();
      index = dotIndex;
      render();
    });
  });

  window.addEventListener("resize", render);
  render();
})();
