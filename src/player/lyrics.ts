// Текст песни (караоке): строки sync.json, gap -- отступ перед строкой.
// Подсветка включается всегда, тайминги есть у каждой строки; строка активна
// до начала следующей (end не участвует -- в паузах между строками текст
// не гаснет); клик по строке перематывает, не трогая паузу. Автоскролл
// к активной строке работает только при развернутой панели: у свернутой
// он сдвигал содержимое бара за край клипа (overflow: clip не скроллится,
// но scrollIntoView скроллил сам .player, пока он был overflow: hidden).

import { prefersReducedMotion } from "../shared/motion";
import type { Song } from "../shared/types";

export function createLyrics(lyricsEl: HTMLElement, shell: HTMLElement, getAudio: () => HTMLAudioElement | null, onSeek: () => void): {
  render(song: Song): void;
  update(): void;
  seek(time: number): void;
  reveal(): void;
} {
  let activeLine: HTMLElement | null = null;
  // после программной перемотки audio.currentTime доезжает не сразу:
  // до фактического применения подсветка и скролл считаются от цели
  // перемотки, иначе клик по строке отрабатывает только со следующей
  let seekTarget: number | null = null;
  let seekAt = 0;

  function render(song: Song): void {
    lyricsEl.textContent = "";
    activeLine = null;
    song.sync.forEach(function (mark) {
      if (mark.gap) {
        const gap = document.createElement("div");
        gap.className = "lyric-gap";
        lyricsEl.appendChild(gap);
      }
      const el = document.createElement("p");
      el.className = "lyric-line";
      el.dataset.start = String(mark.start);
      el.textContent = mark.text;
      lyricsEl.appendChild(el);
    });
  }

  function highlight(line: HTMLElement | null, forceScroll?: boolean): void {
    if (line === activeLine && !forceScroll) return;
    if (activeLine) activeLine.classList.remove("active");
    activeLine = line;
    if (activeLine) {
      activeLine.classList.add("active");
      if (shell.classList.contains("open")) {
        const reduced = prefersReducedMotion();
        activeLine.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
      }
    }
  }

  function update(): void {
    const audio = getAudio();
    if (!audio) return;
    let now = audio.currentTime;
    if (seekTarget !== null) {
      // цель снята, когда время доехало до перемотки (или не поехало вовсе)
      const settled = Math.abs(now - seekTarget) <= 0.35;
      now = seekTarget;
      if (settled || performance.now() - seekAt > 1500) seekTarget = null;
    }
    const lines = lyricsEl.querySelectorAll<HTMLElement>(".lyric-line[data-start]");
    // строки отсортированы по start на сборке: активна последняя строка,
    // чей start уже прошёл, -- подсветка держится до начала следующей
    let current: HTMLElement | null = null;
    for (const line of lines) {
      if (now < Number(line.dataset.start)) break;
      current = line;
    }
    highlight(current);
  }

  // программная перемотка: подсветка и скролл сразу по месту назначения
  function seek(time: number): void {
    seekTarget = time;
    seekAt = performance.now();
    update();
  }

  // показ вкладки с текстом: строка могла стать активной, пока вкладка была
  // скрыта (scrollIntoView по display:none не работает) -- центрируем принудительно
  function reveal(): void {
    update();
    if (activeLine) highlight(activeLine, true);
  }

  // Клик по строке текста -- перемотка; состояние паузы не меняется
  lyricsEl.addEventListener("click", function (event) {
    if (!(event.target instanceof Element)) return;
    const line = event.target.closest<HTMLElement>(".lyric-line");
    const audio = getAudio();
    if (!line || !audio) return;
    const start = Number(line.dataset.start);
    if (!Number.isFinite(start) || !Number.isFinite(audio.duration)) return;
    const target = Math.min(start, Math.max(0, audio.duration - 0.05));
    audio.currentTime = target;
    seek(target);
    // клик -- явное намерение: строка центрируется даже если уже активна
    highlight(line, true);
    if (onSeek) onSeek();
  });

  return { render: render, update: update, seek: seek, reveal: reveal };
}
