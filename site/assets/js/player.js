// Единый плеер: кнопки-чипы (карточки, чат, примеры) и модальное окно
// управляют одним воспроизведением. Открывается обычный трек, промотанный
// до точки старта чипа (фрагмент -- с fragmentStart, полная -- с нуля).
(function () {
  const dataEl = document.getElementById("songs-data");
  const modal = document.querySelector("[data-player-modal]");
  if (!dataEl || !modal) return;

  const songs = JSON.parse(dataEl.textContent);
  const bySrc = new Map(songs.map((song) => [song.audio, song]));

  const titleEl = modal.querySelector("[data-player-title]");
  const whoEl = modal.querySelector("[data-player-who]");
  const coverEl = modal.querySelector("[data-player-cover]");
  const lyricsEl = modal.querySelector("[data-player-lyrics]");
  const barEl = modal.querySelector("[data-player-bar]");
  const fillEl = modal.querySelector("[data-player-fill]");
  const currentEl = modal.querySelector("[data-player-current]");
  const totalEl = modal.querySelector("[data-player-total]");
  const toggleEl = modal.querySelector("[data-player-toggle]");

  let audio = null;
  let currentSrc = null;
  let startAt = 0;
  let paused = false;
  let progressTimer = null;

  function emit(name) {
    document.dispatchEvent(new CustomEvent("song-audio-" + name));
  }

  function formatTime(value) {
    const s = Math.max(0, Math.ceil(value));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }

  function clearTimers() {
    if (progressTimer) {
      clearInterval(progressTimer);
      progressTimer = null;
    }
  }

  function chipsFor(src) {
    return Array.from(document.querySelectorAll('[data-audio="' + CSS.escape(src) + '"]'));
  }

  function renderChips(playing) {
    if (!currentSrc) return;
    chipsFor(currentSrc).forEach(function (chip) {
      chip.classList.toggle("playing", playing);
      chip.setAttribute("aria-pressed", playing ? "true" : "false");
    });
  }

  function updateChips() {
    if (!currentSrc || !audio) return;
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
    const progress = Math.min(1, audio.currentTime / audio.duration);
    chipsFor(currentSrc).forEach(function (chip) {
      const wave = chip.querySelector(".wave");
      if (wave) wave.style.setProperty("--wave", (progress * 100).toFixed(1) + "%");
    });
  }

  function renderModal() {
    const duration = Number.isFinite(audio && audio.duration) ? audio.duration : 0;
    const progress = duration > 0 ? Math.max(0, Math.min(1, audio.currentTime / duration)) : 0;
    fillEl.style.width = (progress * 100).toFixed(1) + "%";
    barEl.setAttribute("aria-valuenow", Math.round(progress * 100));
    currentEl.textContent = formatTime(audio.currentTime);
    if (duration > 0) totalEl.textContent = formatTime(duration);
  }

  function progressTick() {
    if (!audio || paused) return;
    renderModal();
    updateChips();
    updateKaraoke();
  }

  // Естественное завершение: закрываем окно. Событие close у dialog
  // асинхронное, поэтому останавливаем звук до закрытия.
  function finish() {
    stop();
    if (modal.open) modal.close();
  }

  function stop() {
    const wasPlaying = Boolean(audio);
    clearTimers();
    if (audio) {
      audio.pause();
      audio = null;
    }
    renderChips(false);
    chipsFor(currentSrc).forEach(function (chip) {
      const wave = chip.querySelector(".wave");
      if (wave) wave.style.setProperty("--wave", "0%");
    });
    currentSrc = null;
    startAt = 0;
    paused = false;
    if (wasPlaying) emit("stop");
  }

  function pause() {
    if (!audio) return;
    audio.pause();
    paused = true;
    renderChips(false);
    modal.classList.add("paused");
  }

  function resume() {
    if (!audio) return;
    audio.play().catch(function () {
      stop();
    });
    paused = false;
    renderChips(true);
    modal.classList.remove("paused");
  }

  let activeLine = null;

  // Текст в плеере: строки sync.json (текст + тайминги); gap -- отступ перед
  // строкой. Подсветка включается всегда, тайминги есть у каждой строки.
  function renderLyrics(song) {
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

  function updateKaraoke() {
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
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      activeLine.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
    }
  }

  const FALLBACK_COVER = "/assets/img/hero.webp";

  // Подсветка панели в тон обложки: приоритет у accent из meta.json,
  // иначе усреднённый цвет картинки.
  function applyTint(song, src) {
    if (song.accent && /^#[0-9a-f]{6}$/i.test(song.accent)) {
      modal.style.setProperty("--cover-tint", song.accent);
      return;
    }
    const img = new Image();
    img.onload = function () {
      const grid = 10;
      const canvas = document.createElement("canvas");
      canvas.width = grid;
      canvas.height = grid;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, grid, grid);
      const data = ctx.getImageData(0, 0, grid, grid).data;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let i = 0; i < data.length; i += 4) {
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
      }
      const px = data.length / 4;
      modal.style.setProperty("--cover-tint", "rgb(" + Math.round(r / px) + ", " + Math.round(g / px) + ", " + Math.round(b / px) + ")");
    };
    img.src = src;
  }

  function showSong(song) {
    titleEl.textContent = song.title;
    whoEl.textContent = song.who;
    renderLyrics(song);
    const cover = song.cover || FALLBACK_COVER;
    coverEl.src = cover;
    applyTint(song, cover);
  }

  function play(src, start) {
    const song = bySrc.get(src);
    if (!song) return;

    // Повторный клик по тому же чипу -- пауза/продолжить; клик по другому
    // чипу того же файла (фрагмент или полная версия) -- перезапуск
    // с новой позиции.
    if (src === currentSrc) {
      if (start === startAt) {
        if (paused) resume();
        else pause();
        return;
      }
      stop();
    } else {
      stop();
    }

    currentSrc = src;
    startAt = start;
    showSong(song);
    totalEl.textContent = "0:00";
    currentEl.textContent = "0:00";
    fillEl.style.width = "0%";
    modal.classList.remove("paused");
    if (!modal.open) modal.showModal();

    audio = new Audio(src);
    audio.volume = 1;
    const el = audio;
    el.addEventListener("error", function () {
      if (audio === el) finish();
    });
    el.addEventListener("ended", function () {
      if (audio === el) finish();
    });
    el.addEventListener("loadedmetadata", function () {
      if (audio === el) renderModal();
    });

    renderChips(true);
    emit("start");
    progressTimer = setInterval(progressTick, 250);

    el.addEventListener("canplay", function onCanPlay() {
      el.removeEventListener("canplay", onCanPlay);
      if (audio !== el) return;
      if (startAt > 0 && Number.isFinite(el.duration)) {
        el.currentTime = Math.min(startAt, Math.max(0, el.duration - 0.05));
      }
      updateKaraoke();
      el.play().catch(function () {
        if (audio === el) finish();
      });
    });
    el.load();
  }

  function step(delta) {
    if (!currentSrc) return;
    const index = songs.findIndex(function (song) { return song.audio === currentSrc; });
    if (index === -1) return;
    const next = songs[(index + delta + songs.length) % songs.length];
    play(next.audio, 0);
  }

  document.addEventListener("click", function (event) {
    if (!(event.target instanceof Element)) return;

    const close = event.target.closest("[data-player-close]");
    if (close) {
      modal.close();
      return;
    }

    const chip = event.target.closest("[data-audio]");
    if (!chip) return;
    event.preventDefault();

    play(chip.dataset.audio, Number.parseFloat(chip.dataset.start || "0") || 0);
  });

  toggleEl.addEventListener("click", function () {
    if (!audio) return;
    if (paused) resume();
    else pause();
  });

  modal.querySelector("[data-player-prev]").addEventListener("click", function () {
    step(-1);
  });
  modal.querySelector("[data-player-next]").addEventListener("click", function () {
    step(1);
  });

  modal.addEventListener("close", function () {
    stop();
  });

  function seekTo(clientX) {
    if (!audio) return;
    const rect = barEl.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      audio.currentTime = fraction * audio.duration;
      renderModal();
      updateChips();
      updateKaraoke();
    }
  }

  barEl.addEventListener("pointerdown", function (event) {
    if (!audio) return;
    barEl.setPointerCapture(event.pointerId);
    seekTo(event.clientX);
    function onMove(moveEvent) {
      seekTo(moveEvent.clientX);
    }
    function onUp() {
      barEl.removeEventListener("pointermove", onMove);
      barEl.removeEventListener("pointerup", onUp);
    }
    barEl.addEventListener("pointermove", onMove);
    barEl.addEventListener("pointerup", onUp);
  });

  barEl.addEventListener("keydown", function (event) {
    if (!audio) return;
    const skip = event.key === "ArrowRight" ? 5 : event.key === "ArrowLeft" ? -5 : 0;
    if (!skip) return;
    event.preventDefault();
    audio.currentTime = Math.max(0, audio.currentTime + skip);
    renderModal();
    updateChips();
    updateKaraoke();
  });
})();
