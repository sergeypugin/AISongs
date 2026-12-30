// Текст песни (караоке): строки sync.json, gap -- отступ перед строкой.
// Подсветка включается всегда, тайминги есть у каждой строки; клик по
// строке перематывает, не трогая паузу. Автоскролл к активной строке
// работает только при развернутой панели: у свернутой он сдвигал
// содержимое бара за край клипа (overflow: clip не скроллится, но
// scrollIntoView скроллил сам .player, пока он был overflow: hidden).

export function createLyrics(lyricsEl, shell, getAudio, onSeek) {
  let activeLine = null;
  // после программной перемотки audio.currentTime доезжает не сразу:
  // до фактического применения подсветка и скролл считаются от цели
  // перемотки, иначе клик по строке отрабатывает только со следующей
  let seekTarget = null;
  let seekAt = 0;

  function render(song) {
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
      el.dataset.start = mark.start;
      el.dataset.end = mark.end;
      el.textContent = mark.text;
      lyricsEl.appendChild(el);
    });
  }

  function highlight(line, forceScroll) {
    if (line === activeLine && !forceScroll) return;
    if (activeLine) activeLine.classList.remove("active");
    activeLine = line;
    if (activeLine) {
      activeLine.classList.add("active");
      if (shell.classList.contains("open")) {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        activeLine.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
      }
    }
  }

  function update() {
    const audio = getAudio();
    if (!audio) return;
    let now = audio.currentTime;
    if (seekTarget !== null) {
      // цель снята, когда время доехало до перемотки (или не поехало вовсе)
      const settled = Math.abs(now - seekTarget) <= 0.35;
      now = seekTarget;
      if (settled || performance.now() - seekAt > 1500) seekTarget = null;
    }
    const lines = lyricsEl.querySelectorAll(".lyric-line[data-start]");
    let current = null;
    for (const line of lines) {
      if (now >= Number(line.dataset.start) && now < Number(line.dataset.end)) {
        current = line;
        break;
      }
    }
    highlight(current);
  }

  // программная перемотка: подсветка и скролл сразу по месту назначения
  function seek(time) {
    seekTarget = time;
    seekAt = performance.now();
    update();
  }

  // Клик по строке текста -- перемотка; состояние паузы не меняется
  lyricsEl.addEventListener("click", function (event) {
    if (!(event.target instanceof Element)) return;
    const line = event.target.closest(".lyric-line");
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

  return { render: render, update: update, seek: seek };
}
