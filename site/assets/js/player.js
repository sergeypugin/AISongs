// Ядро плеера: кнопки-чипы (карточки, чат, примеры) и плавающая панель
// управляют одним воспроизведением. Панель -- один элемент: бар (можно
// перетащить за грип) разворачивается в окно с вкладками
// «О треке / Текст / Очередь» (классы on/open). Последний трек и позиция
// живут в localStorage: при возвращении бар ждет на паузе и продолжает
// с того же места. Слои -- в модулях рядом: player-position.js,
// player-queue.js, player-lyrics.js, player-colors.js.

import { createPosition } from "./player-position.js";
import { createQueue } from "./player-queue.js";
import { createLyrics } from "./player-lyrics.js";
import { createCover } from "./player-cover.js";
import { applyCoverColors } from "./player-colors.js";
import { createShare } from "./player-share.js";

(function () {
  const dataEl = document.getElementById("songs-data");
  const shell = document.querySelector("[data-player]");
  if (!dataEl || !shell) return;

  const songs = JSON.parse(dataEl.textContent);
  const bySrc = new Map(songs.map((song) => [song.audio, song]));

  const FALLBACK_COVER = "/assets/img/hero.webp";
  const LAST_KEY = "player-last";
  const MODES_KEY = "player-modes";
  // было ли окно развернуто: на новом визите возвращаем тот же вид
  const OPEN_KEY = "player-open";
  // мобильная ветка плеера: узкий вьюпорт, а на таче также до 640px по
  // ширине (щель 561-640, где шапка уже компактная) или до 560px по высоте
  // (телефон в ландшафте); задублено с CSS и player-position.js
  const MOBILE_LIKE = window.matchMedia(
    "(width <= 560px), (pointer: coarse) and (width <= 640px), (pointer: coarse) and (height <= 560px)"
  );
  // подписи режимов: тултипы кнопок и тосты берут строки отсюда
  const MODE_LABELS = {
    repeat: { off: "Без повтора", all: "Повтор очереди", one: "Повтор трека" },
    shuffle: { on: "Случайный порядок", off: "По порядку" },
    // тултип шаффла показывает режим, который включится по клику
    shuffleTip: { on: "По порядку", off: "Случайный порядок" }
  };

  const titles = Array.from(shell.querySelectorAll("[data-player-title]"));
  const whoEl = shell.querySelector("[data-player-who]");
  const coverEl = shell.querySelector("[data-player-cover]");
  const coverBox = shell.querySelector(".player-cover-box");
  const fills = Array.from(shell.querySelectorAll("[data-player-fill]"));
  const toggles = Array.from(shell.querySelectorAll("[data-player-toggle]"));
  const currentEl = shell.querySelector("[data-player-current]");
  const totalEl = shell.querySelector("[data-player-total]");
  const miniTimeEl = shell.querySelector("[data-player-mini-time]");
  const barEl = shell.querySelector("[data-player-bar]");
  const lyricsEl = shell.querySelector("[data-player-lyrics]");
  const toastEl = shell.querySelector("[data-player-toast]");
  const minibar = shell.querySelector("[data-player-minibar]");
  const grip = shell.querySelector("[data-player-grip]");
  const windowGrip = shell.querySelector("[data-player-grip-window]");
  const full = shell.querySelector(".player-full");
  const topBar = shell.querySelector(".player-top");
  // фон под модальным окном телефона: все дети body, кроме самой панели
  const inertTargets = Array.from(document.body.children).filter(function (el) {
    return el instanceof HTMLElement && el.tagName !== "SCRIPT" && el !== shell && !el.contains(shell);
  });
  const queueEl = shell.querySelector("[data-player-queue]");
  const tabs = Array.from(shell.querySelectorAll("[data-player-tab]"));
  const stages = Array.from(shell.querySelectorAll("[data-player-stage]"));
  const repeatBtns = Array.from(shell.querySelectorAll("[data-player-repeat]"));
  const shuffleBtns = Array.from(shell.querySelectorAll("[data-player-shuffle]"));
  const queueBtns = Array.from(shell.querySelectorAll("[data-player-queue-open]"));
  const expandBtns = Array.from(shell.querySelectorAll("[data-player-expand]"));
  const lyricsBtns = Array.from(shell.querySelectorAll("[data-player-lyrics-open]"));

  let audio = null;
  let currentSrc = null;
  let startAt = 0;
  let paused = false;
  let progressTimer = null;
  let repeatMode = "off";
  let shuffleOn = false;
  let history = [];
  let toastTimer = null;
  let seeked = false;
  let restored = null; // {src, time} -- трек и позиция с прошлого визита
  let saveCounter = 0;
  let lastFocus = null; // куда вернуть фокус при сворачивании модалки

  // контракт для ribbon.js: события song-audio-start и song-audio-stop
  function emit(name) {
    document.dispatchEvent(new CustomEvent("song-audio-" + name));
  }

  function formatTime(value) {
    const s = Math.max(0, Math.ceil(value));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }

  const position = createPosition(shell, grip, windowGrip);

  const queue = createQueue(queueEl, songs, {
    fallbackCover: FALLBACK_COVER,
    formatTime: formatTime,
    onPick: function (song) {
      play(song.audio, 0, false, "queue");
    }
  });

  const lyrics = createLyrics(lyricsEl, shell, function () {
    return audio;
  }, function () {
    renderProgress();
  });

  const coverView = createCover(coverBox, coverEl, {
    fallbackCover: FALLBACK_COVER,
    getNeighbor: pickNeighbor,
    onAdvance: advance
  });

  createShare(shell.querySelector("[data-player-share]"), {
    // до первого плея после перезагрузки текущий трек -- restored
    getSong: function () {
      return bySrc.get(currentSrc) || (restored && bySrc.get(restored.src));
    },
    toast: showToast
  });

  // мягкая смена текста и вкладок: короткий въезд вместо мгновенной подмены
  function swapIn(el, rise) {
    if (!el.animate) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    el.animate(
      [{ opacity: 0, transform: "translateY(" + (rise || 5) + "px)" }, { opacity: 1, transform: "none" }],
      { duration: 240, easing: "ease-out" }
    );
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
      // у фрагмента и полной версии общий audio: активен только чип,
      // чей data-start совпал с запущенной версией
      const active = Number(chip.dataset.start) === startAt;
      chip.classList.toggle("playing", playing && active);
      chip.setAttribute("aria-pressed", playing && active ? "true" : "false");
    });
  }

  function renderProgress() {
    const duration = Number.isFinite(audio && audio.duration) ? audio.duration : 0;
    const progress = duration > 0 ? Math.max(0, Math.min(1, audio.currentTime / duration)) : 0;
    fills.forEach(function (fill) {
      fill.style.width = (progress * 100).toFixed(1) + "%";
    });
    miniTimeEl.textContent = formatTime(audio.currentTime) + " / " + formatTime(duration);
    barEl.setAttribute("aria-valuenow", Math.round(progress * 100));
    currentEl.textContent = formatTime(audio.currentTime);
    if (duration > 0) totalEl.textContent = formatTime(duration);
  }

  function progressTick() {
    if (!audio || paused) return;
    renderProgress();
    lyrics.update();
    // позицию для «продолжить с места» сохраняем примерно раз в 5 секунд
    saveCounter += 1;
    if (saveCounter >= 20) {
      saveCounter = 0;
      savePosition();
    }
  }

  function expand() {
    position.expandPlace();
    const wasOpen = shell.classList.contains("open");
    shell.classList.add("open");
    if (wasOpen) return;
    const act = document.activeElement;
    // клик по кнопкам внутри уже открытого окна и по бару не должен
    // подменять цель возврата фокуса
    lastFocus = act instanceof HTMLElement && act !== document.body && (!shell.contains(act) || act === minibar) ? act : null;
    full.focus({ preventScroll: true });
    lyrics.update();
    saveOpen(true);
    syncScrollLock();
  }

  // фокус возвращается туда, где человек был до открытия окна
  function restoreFocus() {
    if (!lastFocus) return;
    const el = lastFocus;
    lastFocus = null;
    if (el.isConnected) el.focus({ preventScroll: true });
  }

  function collapse() {
    shell.classList.remove("open");
    position.placeHome();
    saveOpen(false);
    syncScrollLock();
    restoreFocus();
  }

  // Естественное завершение очереди: прячем панель целиком
  function finish() {
    stop();
    shell.classList.remove("open");
    shell.classList.remove("on");
    saveOpen(false);
    syncScrollLock();
    restoreFocus();
  }

  // фулскрин-окно на телефоне -- модалка: лочим документ, чтобы страница
  // не листалась из-под панели, а адресная строка не дергала 100dvh;
  // окно объявляется диалогом, фон уходит в inert -- таб и скринридер
  // не протекают на страницу под панелью
  function syncScrollLock() {
    const lock = shell.classList.contains("open") && MOBILE_LIKE.matches;
    document.documentElement.classList.toggle("player-lock", lock);
    if (lock) full.setAttribute("aria-modal", "true");
    else full.removeAttribute("aria-modal");
    inertTargets.forEach(function (el) { el.inert = lock; });
  }

  MOBILE_LIKE.addEventListener("change", syncScrollLock);

  // ловушка фокуса модального окна на мобильной ветке: фон уже в inert,
  // но таб с крайних контролей уходил бы за пределы документа --
  // заворачиваем по кругу; на десктопе панель немодальна и не мешает
  full.addEventListener("keydown", function (event) {
    if (event.key !== "Tab") return;
    if (!shell.classList.contains("open") || !MOBILE_LIKE.matches) return;
    const focusables = Array.from(full.querySelectorAll("button, [href], input, select, textarea, [tabindex]")).filter(function (el) {
      return el.tabIndex >= 0 && !el.disabled && el.getClientRects().length > 0;
    });
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    const inside = full.contains(active);
    if (event.shiftKey && (!inside || active === first)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (!inside || active === last)) {
      event.preventDefault();
      first.focus();
    }
  });

  // непрерывные вертикальные свайпы мобильной ветки: панель следует за
  // пальцем, доведенный жест переводит состояние, недотянутый --
  // пружиной возвращается. Вниз по шапке окна -- свернуть, вверх по бару --
  // развернуть (только если жест начался на баре); у обложки свой жест --
  // в player-cover.js. Без pointer capture: перехват указателя ломает
  // клики по кнопкам внутри зоны; после реального перетаскивания клик
  // гасится, чтобы панель не раскрыла повторно
  const SWIPE_START = 12;
  const SWIPE_COMMIT = 0.3;
  let clickGuard = 0;

  function swallowClick() {
    if (clickGuard) return;
    function eat(event) {
      window.removeEventListener("click", eat, true);
      clickGuard = 0;
      event.stopPropagation();
      event.preventDefault();
    }
    window.addEventListener("click", eat, true);
    clickGuard = window.setTimeout(function () {
      clickGuard = 0;
      window.removeEventListener("click", eat, true);
    }, 400);
  }

  function onSwipePanel(el, toOpen) {
    let pid = null;
    let startX = 0;
    let startY = 0;
    let active = false;
    let progress = 0;
    el.addEventListener("pointerdown", function (event) {
      if (event.pointerType !== "touch" || !MOBILE_LIKE.matches) return;
      // второй палец не должен затирать состояние активного жеста
      if (pid !== null) return;
      // разворачивать может только бар, сворачивать -- только окно
      if (shell.classList.contains("open") === toOpen) return;
      pid = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
      active = false;
      progress = 0;
      document.addEventListener("pointermove", track);
      document.addEventListener("pointerup", end);
      document.addEventListener("pointercancel", cancel);
    });
    function detach() {
      document.removeEventListener("pointermove", track);
      document.removeEventListener("pointerup", end);
      document.removeEventListener("pointercancel", cancel);
    }
    function track(event) {
      if (event.pointerId !== pid) return;
      const dx = Math.abs(event.clientX - startX);
      const dy = event.clientY - startY;
      const px = toOpen ? -dy : dy;
      if (!active) {
        // горизонтальный жест не наш: отпускаем
        if (dx > 24 && dx > Math.abs(dy) * 1.4) {
          pid = null;
          detach();
          return;
        }
        if (px < SWIPE_START || px <= dx * 1.4) return;
        active = true;
        // класс и промежуточная геометрия -- как при драге за грип:
        // без плавности, панель следует за пальцем
        shell.classList.add("dragging");
      }
      progress = position.swipeFollow(px, toOpen);
    }
    function end(event) {
      if (event.pointerId !== pid) return;
      pid = null;
      detach();
      if (!active) return;
      active = false;
      const commit = progress >= SWIPE_COMMIT;
      swallowClick();
      shell.classList.remove("dragging");
      position.swipeReset(toOpen);
      if (commit) {
        if (toOpen) expand();
        else collapse();
      }
    }
    function cancel(event) {
      if (event.pointerId !== pid) return;
      pid = null;
      detach();
      if (!active) return;
      active = false;
      shell.classList.remove("dragging");
      position.swipeReset(toOpen);
    }
  }

  onSwipePanel(topBar, false);
  onSwipePanel(minibar, true);
  // свайп вниз по обложке -- та же непрерывная логика, что у шапки:
  // горизонтальную ось onSwipePanel сам отпускает смене трека
  onSwipePanel(coverBox, false);

  function stop() {
    savePosition();
    const wasPlaying = Boolean(audio);
    clearTimers();
    if (audio) {
      audio.pause();
      // сброс src освобождает ресурс трека; запоздалые события старого
      // элемента отсечены guard-ами if (audio === el)
      audio.removeAttribute("src");
      audio.load();
      audio = null;
    }
    renderChips(false);
    currentSrc = null;
    startAt = 0;
    paused = false;
    history = [];
    shell.classList.remove("paused");
    if (wasPlaying) emit("stop");
  }

  // последний трек и позиция -- для «вернулся, а плеер ждет на паузе»
  function savePosition() {
    if (!audio || !currentSrc) return;
    let time = audio.currentTime || 0;
    if (Number.isFinite(audio.duration) && audio.duration > 0 && time > audio.duration - 2) time = 0;
    try {
      localStorage.setItem(LAST_KEY, JSON.stringify({ src: currentSrc, time: time }));
    } catch {
      /* приватный режим -- переживем */
    }
  }

  // режимы живут между визитами отдельно от трека: человек не должен
  // выставлять повтор и рандом заново на каждой странице
  function saveModes() {
    try {
      localStorage.setItem(MODES_KEY, JSON.stringify({ repeat: repeatMode, shuffle: shuffleOn }));
    } catch {
      /* приватный режим -- переживем */
    }
  }

  // развернутость окна -- вид в рамках вкладки: перезагрузки и переходы
  // помнят, новый визит начинается с бара (sessionStorage, не localStorage)
  function saveOpen(open) {
    try {
      sessionStorage.setItem(OPEN_KEY, open ? "1" : "0");
    } catch {
      /* приватный режим -- переживем */
    }
  }

  function restoreModes() {
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(MODES_KEY));
    } catch {
      saved = null;
    }
    if (saved && (saved.repeat === "off" || saved.repeat === "all" || saved.repeat === "one")) {
      repeatMode = saved.repeat;
    }
    if (saved && typeof saved.shuffle === "boolean") {
      shuffleOn = saved.shuffle;
    }
    syncModes();
  }

  function restoreLast() {
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(LAST_KEY));
    } catch {
      saved = null;
    }
    if (!saved || !saved.src) return;
    const song = bySrc.get(saved.src);
    if (!song) return;
    const time = Math.max(0, Number(saved.time) || 0);
    restored = { src: saved.src, time: time };
    showSong(song);
    paused = true;
    syncPauseUi();
    shell.classList.add("on");
    miniTimeEl.textContent = formatTime(time);
    fills.forEach(function (fill) {
      fill.style.width = "0%";
    });
    let reopen = false;
    try {
      reopen = sessionStorage.getItem(OPEN_KEY) === "1";
    } catch {
      /* приватный режим -- оставляем бар */
    }
    if (reopen) expand();
    // длительность трека неизвестна без загрузки: добираем metadata-пробой
    const probe = new Audio();
    probe.preload = "metadata";
    probe.addEventListener("loadedmetadata", function () {
      if (audio || currentSrc || !restored) return;
      if (!Number.isFinite(probe.duration) || probe.duration <= 0) return;
      totalEl.textContent = formatTime(probe.duration);
      miniTimeEl.textContent = formatTime(time) + " / " + formatTime(probe.duration);
      const fraction = Math.max(0, Math.min(1, time / probe.duration));
      fills.forEach(function (fill) {
        fill.style.width = (fraction * 100).toFixed(1) + "%";
      });
    }, { once: true });
    probe.src = saved.src;
  }

  function syncPauseUi() {
    shell.classList.toggle("paused", paused);
    const label = paused ? "Продолжить" : "Пауза";
    toggles.forEach(function (btn) {
      btn.setAttribute("aria-label", label);
    });
  }

  // song-audio-stop на паузе сознательно не эмитится: лента возобновляет
  // автолистание только на полном конце трека
  function pause() {
    if (!audio) return;
    audio.pause();
    paused = true;
    savePosition();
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
    emit("start");
    syncPauseUi();
  }

  function showSong(song) {
    titles.forEach(function (el) {
      el.textContent = song.title;
      swapIn(el);
    });
    whoEl.textContent = song.who;
    swapIn(whoEl);
    lyrics.render(song);
    const cover = song.cover || FALLBACK_COVER;
    coverView.set(cover);
    applyCoverColors(cover);
    queue.update(currentSrc);
  }

  function play(src, start, auto, nextTab, force, keepOnPlayError, openPlayer) {
    const song = bySrc.get(src);
    if (!song) return;
    restored = null;

    // Повторный клик по тому же чипу -- пауза/продолжить; клик по другому
    // чипу того же файла (фрагмент или полная версия) -- перезапуск
    // с новой позиции; force -- рестарт того же трека: Next/Prev и свайп
    // при каталоге из одной песни возвращают соседа, равный текущему.
    if (src === currentSrc) {
      if (start === startAt && !force) {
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
    if (nextTab) setTab(nextTab);
    totalEl.textContent = "0:00";
    currentEl.textContent = "0:00";
    fills.forEach(function (fill) {
      fill.style.width = "0%";
    });
    miniTimeEl.textContent = "0:00 / 0:00";
    syncPauseUi();
    saveCounter = 0;
    // панель, спрятанная после конца очереди, возвращается на свое место
    if (!shell.classList.contains("on")) position.placeHome();
    shell.classList.add("on");
    // авто-переход очереди не разворачивает свернутую панель
    if (!auto || openPlayer) expand();

    audio = new Audio(src);
    audio.volume = 1;
    const el = audio;
    el.addEventListener("error", function () {
      if (audio === el) finish();
    });
    el.addEventListener("ended", function () {
      if (audio !== el) return;
      // режимы повтора: один трек -- рестарт, очередь -- следующий по кругу;
      // без повтора очередь доигрывается до конца и панель прячется
      if (repeatMode === "one") {
        el.currentTime = 0;
        el.play().catch(function () {
          if (audio !== el) return;
          finish();
        });
        return;
      }
      const isLast = songs[songs.length - 1].audio === currentSrc;
      if (repeatMode === "all" || !isLast) {
        step(1, true);
        return;
      }
      finish();
    });
    el.addEventListener("loadedmetadata", function () {
      if (audio === el) renderProgress();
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
      lyrics.seek(startAt);
      // пауза могла наступить, пока трек грузился: не включаем звук вопреки ей
      if (paused) return;
      el.play().catch(function () {
        if (audio !== el) return;
        if (keepOnPlayError) {
          paused = true;
          renderChips(false);
          syncPauseUi();
          savePosition();
          // звук так и не начался: возвращаем ленте автолистание
          emit("stop");
          return;
        }
        finish();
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

  // сосед по очереди без побочных эффектов: с шаффлом вперед -- случайный,
  // назад -- из истории, без шаффла -- по кругу; свайп по обложке
  // подглядывает соседа им же, чтобы подсмотренный и запущенный совпали
  function pickNeighbor(delta) {
    if (!currentSrc) return null;
    const index = songs.findIndex(function (song) { return song.audio === currentSrc; });
    if (index === -1) return null;
    if (shuffleOn && delta > 0 && songs.length > 1) {
      let candidate;
      do {
        candidate = songs[Math.floor(Math.random() * songs.length)];
      } while (candidate.audio === currentSrc);
      return candidate;
    }
    if (shuffleOn && delta < 0 && history.length) {
      return bySrc.get(history[history.length - 1]) || songs[(index - 1 + songs.length) % songs.length];
    }
    return songs[(index + delta + songs.length) % songs.length];
  }

  // запуск соседа с побочными эффектами истории шаффла
  function advance(delta, song, auto) {
    if (shuffleOn && delta > 0 && songs.length > 1) {
      history.push(currentSrc);
      if (history.length > 50) history.shift();
    } else if (shuffleOn && delta < 0 && history.length) {
      history.pop();
    }
    play(song.audio, 0, auto, null, song.audio === currentSrc);
  }

  function step(delta, auto) {
    const song = pickNeighbor(delta);
    if (song) advance(delta, song, auto);
  }

  // вкладки окна: обложка, текст или очередь

  function setTab(next) {
    tabs.forEach(function (btn) {
      btn.classList.toggle("on", btn.dataset.playerTab === next);
    });
    stages.forEach(function (el) {
      const turningOn = el.dataset.playerStage === next;
      const wasOn = el.classList.contains("on");
      el.classList.toggle("on", turningOn);
      if (turningOn && !wasOn) swapIn(el, 8);
    });
    if (next === "queue") {
      queue.render(currentSrc);
      queue.probeDurations();
    }
    if (next === "lyrics") lyrics.update();
  }

  tabs.forEach(function (btn) {
    btn.addEventListener("click", function () {
      setTab(btn.dataset.playerTab);
    });
  });

  // режимы: повтор -- цикл off -> вся очередь -> текущий трек, шаффл --
  // тумблер; кнопки задублированы (hover-ряд бара и окно), синхронизируем все

  function syncModes() {
    repeatBtns.forEach(function (btn) {
      btn.dataset.mode = repeatMode;
      btn.dataset.tip = MODE_LABELS.repeat[repeatMode];
      btn.setAttribute("aria-pressed", repeatMode !== "off" ? "true" : "false");
    });
    shuffleBtns.forEach(function (btn) {
      btn.dataset.on = shuffleOn ? "true" : "false";
      btn.dataset.tip = shuffleOn ? MODE_LABELS.shuffleTip.on : MODE_LABELS.shuffleTip.off;
      btn.setAttribute("aria-pressed", shuffleOn ? "true" : "false");
    });
  }

  function cycleRepeat() {
    repeatMode = repeatMode === "off" ? "all" : repeatMode === "all" ? "one" : "off";
    syncModes();
    saveModes();
    showToast(MODE_LABELS.repeat[repeatMode]);
  }

  repeatBtns.forEach(function (btn) {
    btn.addEventListener("click", cycleRepeat);
  });

  shuffleBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      shuffleOn = !shuffleOn;
      syncModes();
      saveModes();
      showToast(shuffleOn ? MODE_LABELS.shuffle.on : MODE_LABELS.shuffle.off);
    });
  });

  queueBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      expand();
      setTab("queue");
    });
  });

  expandBtns.forEach(function (btn) {
    btn.addEventListener("click", expand);
  });

  lyricsBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      expand();
      setTab("lyrics");
    });
  });

  document.addEventListener("click", function (event) {
    if (!(event.target instanceof Element)) return;

    const close = event.target.closest("[data-player-close]");
    if (close) {
      finish();
      return;
    }

    // Свернуть: панель сжимается в бар, звук продолжается
    const min = event.target.closest("[data-player-min]");
    if (min) {
      collapse();
      return;
    }

    const mini = event.target.closest("[data-player-minibar]");
    if (mini) {
      if (!event.target.closest("[data-player-toggle], [data-player-grip], [data-player-hover-row]")) expand();
      return;
    }

    const chip = event.target.closest("[data-audio]");
    if (!chip) return;
    event.preventDefault();

    play(chip.dataset.audio, Number.parseFloat(chip.dataset.start || "0") || 0, false, "about");
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && shell.classList.contains("open")) collapse();
  });

  toggles.forEach(function (btn) {
    btn.addEventListener("click", function () {
      if (!audio) {
        // панель ждала с прошлым треком: кнопка плей продолжает с места
        if (restored) {
          const last = restored;
          restored = null;
          play(last.src, last.time, false);
        }
        return;
      }
      if (paused) resume();
      else pause();
    });
  });

  shell.querySelector("[data-player-prev]").addEventListener("click", function () {
    step(-1);
  });
  shell.querySelector("[data-player-next]").addEventListener("click", function () {
    step(1);
  });

  // бар не кнопка: Enter и пробел разворачивают вручную
  minibar.addEventListener("keydown", function (event) {
    if (event.target !== minibar) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    expand();
  });

  // страховка: позиция трека сохраняется и при уходе со страницы
  window.addEventListener("beforeunload", savePosition);
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) savePosition();
  });

  function seekTo(clientX) {
    if (!audio) return;
    const rect = barEl.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      const target = fraction * audio.duration;
      audio.currentTime = target;
      seeked = true;
      renderProgress();
      lyrics.seek(target);
    }
  }

  barEl.addEventListener("pointerdown", function (event) {
    if (!audio) return;
    const pid = event.pointerId;
    barEl.setPointerCapture(pid);
    seekTo(event.clientX);
    function onMove(moveEvent) {
      if (moveEvent.pointerId !== pid) return;
      seekTo(moveEvent.clientX);
    }
    function onUp(upEvent) {
      if (upEvent.pointerId !== pid) return;
      barEl.removeEventListener("pointermove", onMove);
      barEl.removeEventListener("pointerup", onUp);
      barEl.removeEventListener("pointercancel", onUp);
    }
    barEl.addEventListener("pointermove", onMove);
    barEl.addEventListener("pointerup", onUp);
    barEl.addEventListener("pointercancel", onUp);
  });

  barEl.addEventListener("keydown", function (event) {
    if (!audio) return;
    const skip = event.key === "ArrowRight" ? 5 : event.key === "ArrowLeft" ? -5 : 0;
    if (!skip) return;
    event.preventDefault();
    const target = Math.max(0, audio.currentTime + skip);
    audio.currentTime = target;
    seeked = true;
    renderProgress();
    lyrics.seek(target);
  });

  restoreModes();
  let songId = "";
  if (window.location.pathname === "/") {
    try {
      songId = decodeURIComponent(window.location.hash.slice(1));
    } catch {
      // битый процент-энкодинг в ссылке -- пробуем id как есть
      songId = window.location.hash.slice(1);
    }
  }
  const linkedSong = songs.find(function (song) { return song.id === songId; });
  if (linkedSong) play(linkedSong.audio, 0, true, "about", false, true, true);
  else restoreLast();
})();
