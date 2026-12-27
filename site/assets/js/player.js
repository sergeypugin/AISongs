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
  const repeatEl = modal.querySelector("[data-player-repeat]");
  const shuffleEl = modal.querySelector("[data-player-shuffle]");
  const toastEl = modal.querySelector("[data-player-toast]");
  const miniEl = document.querySelector("[data-player-mini]");
  const miniTitleEl = document.querySelector("[data-player-mini-title]");
  const miniTimeEl = document.querySelector("[data-player-mini-time]");
  const miniFillEl = document.querySelector("[data-player-mini-fill]");
  const miniToggleEl = document.querySelector("[data-player-mini-toggle]");

  let audio = null;
  let currentSrc = null;
  let startAt = 0;
  let paused = false;
  let progressTimer = null;
  let repeatMode = "off";
  let shuffleOn = false;
  let history = [];
  let toastTimer = null;
  let colorsToken = 0;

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

  function renderModal() {
    const duration = Number.isFinite(audio && audio.duration) ? audio.duration : 0;
    const progress = duration > 0 ? Math.max(0, Math.min(1, audio.currentTime / duration)) : 0;
    fillEl.style.width = (progress * 100).toFixed(1) + "%";
    miniFillEl.style.width = (progress * 100).toFixed(1) + "%";
    miniTimeEl.textContent = formatTime(audio.currentTime) + " / " + formatTime(duration);
    barEl.setAttribute("aria-valuenow", Math.round(progress * 100));
    currentEl.textContent = formatTime(audio.currentTime);
    if (duration > 0) totalEl.textContent = formatTime(duration);
  }

  function progressTick() {
    if (!audio || paused) return;
    renderModal();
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
    currentSrc = null;
    startAt = 0;
    paused = false;
    history = [];
    miniEl.classList.remove("on");
    modal.classList.remove("paused");
    if (wasPlaying) emit("stop");
  }

  function syncPauseUi() {
    modal.classList.toggle("paused", paused);
    miniEl.classList.toggle("paused", paused);
    const label = paused ? "Продолжить" : "Пауза";
    toggleEl.setAttribute("aria-label", label);
    miniToggleEl.setAttribute("aria-label", label);
  }

  function pause() {
    if (!audio) return;
    audio.pause();
    paused = true;
    renderChips(false);
    syncPauseUi();
  }

  function resume() {
    if (!audio) return;
    audio.play().catch(function () {
      stop();
    });
    paused = false;
    renderChips(true);
    syncPauseUi();
  }

  let activeLine = null;
  let keepAlive = false;
  let minimized = false;
  let seeked = false;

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

  // Фон плеера: усреднённые цвета верхней и нижней полосы обложки (по 40%
  // высоты); приглушение к тёмной базе делает CSS через color-mix.
  // token отбрасывает запоздалый onload обложки предыдущего трека
  function applyColors(song, src) {
    const token = ++colorsToken;
    const img = new Image();
    img.onload = function () {
      if (token !== colorsToken) return;
      const grid = 10;
      const canvas = document.createElement("canvas");
      canvas.width = grid;
      canvas.height = grid;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, grid, grid);
      const data = ctx.getImageData(0, 0, grid, grid).data;
      // переменные на <html>: их видят и модалка, и мини-бар
      document.documentElement.style.setProperty("--player-img-top", averageRows(data, grid, 0, 4));
      document.documentElement.style.setProperty("--player-img-bottom", averageRows(data, grid, 6, 10));
    };
    img.src = src;
  }

  function averageRows(data, grid, from, to) {
    let r = 0;
    let g = 0;
    let b = 0;
    let count = 0;
    for (let y = from; y < to; y++) {
      for (let x = 0; x < grid; x++) {
        const i = (y * grid + x) * 4;
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
        count++;
      }
    }
    return "rgb(" + Math.round(r / count) + ", " + Math.round(g / count) + ", " + Math.round(b / count) + ")";
  }

  function showSong(song) {
    titleEl.textContent = song.title;
    whoEl.textContent = song.who;
    miniTitleEl.textContent = song.title;
    renderLyrics(song);
    const cover = song.cover || FALLBACK_COVER;
    coverEl.src = cover;
    applyColors(song, cover);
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
    seeked = false;
    showSong(song);
    totalEl.textContent = "0:00";
    currentEl.textContent = "0:00";
    fillEl.style.width = "0%";
    miniFillEl.style.width = "0%";
    miniTimeEl.textContent = "0:00 / 0:00";
    syncPauseUi();
    if (!modal.open && !minimized) modal.showModal();

    audio = new Audio(src);
    audio.volume = 1;
    const el = audio;
    el.addEventListener("error", function () {
      if (audio === el) finish();
    });
    el.addEventListener("ended", function () {
      if (audio !== el) return;
      // режимы повтора: один трек -- рестарт, очередь -- следующий по кругу
      if (repeatMode === "one") {
        el.currentTime = 0;
        el.play().catch(function () {
          finish();
        });
        return;
      }
      if (repeatMode === "all") {
        step(1);
        return;
      }
      finish();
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
      if (!seeked && Number.isFinite(el.duration) && el.currentTime < startAt) {
        el.currentTime = Math.min(startAt, Math.max(0, el.duration - 0.05));
      }
      updateKaraoke();
      // пауза могла наступить, пока трек грузился: не включаем звук вопреки ей
      if (paused) return;
      el.play().catch(function () {
        if (audio === el) finish();
      });
    });
    el.load();
  }

  function showToast(text) {
    toastEl.textContent = text;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove("show");
    }, 1400);
  }

  function step(delta) {
    if (!currentSrc) return;
    const index = songs.findIndex(function (song) { return song.audio === currentSrc; });
    if (index === -1) return;
    let next;
    if (shuffleOn && delta > 0 && songs.length > 1) {
      let candidate;
      do {
        candidate = songs[Math.floor(Math.random() * songs.length)];
      } while (candidate.audio === currentSrc);
      history.push(currentSrc);
      if (history.length > 50) history.shift();
      next = candidate;
    } else if (shuffleOn && delta < 0 && history.length) {
      next = bySrc.get(history.pop()) || songs[(index - 1 + songs.length) % songs.length];
    } else {
      next = songs[(index + delta + songs.length) % songs.length];
    }
    play(next.audio, 0);
  }

  document.addEventListener("click", function (event) {
    if (!(event.target instanceof Element)) return;

    const close = event.target.closest("[data-player-close]");
    if (close) {
      modal.close();
      return;
    }

    // Свернуть: диалог закрываем, но звук продолжается -- открытый modal
    // dialog с display:none ломает hit-test страницы (top layer), поэтому
    // прячем мини-баром, а не классом
    const min = event.target.closest("[data-player-min]");
    if (min) {
      if (modal.open) {
        keepAlive = true;
        modal.close();
      }
      minimized = true;
      miniEl.classList.add("on");
      syncPauseUi();
      return;
    }

    const mini = event.target.closest("[data-player-mini]");
    if (mini) {
      if (event.target.closest("[data-player-mini-toggle]")) {
        if (paused) resume();
        else pause();
        return;
      }
      minimized = false;
      if (!modal.open) modal.showModal();
      miniEl.classList.remove("on");
      return;
    }

    const chip = event.target.closest("[data-audio]");
    if (!chip) return;
    event.preventDefault();
    minimized = false;

    play(chip.dataset.audio, Number.parseFloat(chip.dataset.start || "0") || 0);
  });

  // Клик по строке текста -- перемотка; состояние паузы не меняется
  lyricsEl.addEventListener("click", function (event) {
    if (!(event.target instanceof Element)) return;
    const line = event.target.closest(".lyric-line");
    if (!line || !audio) return;
    const start = Number(line.dataset.start);
    if (!Number.isFinite(start)) return;
    audio.currentTime = Math.min(start, Math.max(0, (Number.isFinite(audio.duration) ? audio.duration : 0) - 0.05));
    seeked = true;
    renderModal();
    updateKaraoke();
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

  repeatEl.addEventListener("click", function () {
    repeatMode = repeatMode === "off" ? "all" : repeatMode === "all" ? "one" : "off";
    repeatEl.dataset.mode = repeatMode;
    repeatEl.setAttribute("aria-pressed", repeatMode === "off" ? "false" : "true");
    showToast(repeatMode === "all" ? "Повтор очереди" : repeatMode === "one" ? "Повтор трека" : "Без повтора");
  });

  shuffleEl.addEventListener("click", function () {
    shuffleOn = !shuffleOn;
    shuffleEl.dataset.on = shuffleOn ? "true" : "false";
    shuffleEl.setAttribute("aria-pressed", shuffleOn ? "true" : "false");
    showToast(shuffleOn ? "Случайный порядок" : "По порядку");
  });

  // мини-бар не кнопка: Enter и пробел разворачивают вручную
  miniEl.addEventListener("keydown", function (event) {
    if (event.target !== miniEl) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    minimized = false;
    if (!modal.open) modal.showModal();
    miniEl.classList.remove("on");
  });

  modal.addEventListener("close", function () {
    // Сворачивание тоже проходит через close(): не останавливаем звук,
    // мини-бар продолжает жить
    if (keepAlive) {
      keepAlive = false;
      return;
    }
    stop();
  });

  function seekTo(clientX) {
    if (!audio) return;
    const rect = barEl.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      audio.currentTime = fraction * audio.duration;
      seeked = true;
      renderModal();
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
    seeked = true;
    renderModal();
    updateKaraoke();
  });
})();
