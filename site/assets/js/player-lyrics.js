// Текст песни (караоке): строки sync.json, gap -- отступ перед строкой.
// Подсветка включается всегда, тайминги есть у каждой строки; клик по
// строке перематывает, не трогая паузу. Автоскролл к активной строке
// работает только при развернутой панели: у свернутой он сдвигал
// содержимое бара за край клипа (overflow: clip не скроллится, но
// scrollIntoView скроллил сам .player, пока он был overflow: hidden).

export function createLyrics(lyricsEl, shell, getAudio, onSeek) {
  let activeLine = null;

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

  function update() {
    const audio = getAudio();
    if (!audio) return;
    const now = audio.currentTime;
    const lines = lyricsEl.querySelectorAll(".lyric-line[data-start]");
    let current = null;
    for (const line of lines) {
      if (now >= Number(line.dataset.start) && now < Number(line.dataset.end)) {
        current = line;
        break;
      }
    }
    if (current === activeLine) return;
    if (activeLine) activeLine.classList.remove("active");
    activeLine = current;
    if (activeLine) {
      activeLine.classList.add("active");
      if (shell.classList.contains("open")) {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        activeLine.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
      }
    }
  }

  // Клик по строке текста -- перемотка; состояние паузы не меняется
  lyricsEl.addEventListener("click", function (event) {
    if (!(event.target instanceof Element)) return;
    const line = event.target.closest(".lyric-line");
    const audio = getAudio();
    if (!line || !audio) return;
    const start = Number(line.dataset.start);
    if (!Number.isFinite(start)) return;
    audio.currentTime = Math.min(start, Math.max(0, (Number.isFinite(audio.duration) ? audio.duration : 0) - 0.05));
    update();
    if (onSeek) onSeek();
  });

  return { render: render, update: update };
}
