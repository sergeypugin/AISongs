// Движок аудио: чипы (карточки, чат, примеры) и плавающая панель управляют
// одним воспроизведением. Состояние трека, очередь с повтором и шаффлом,
// сохранение позиции -- здесь; разметка панели движку не известна, все
// UI-зависимости -- колбэки общего контекста PlayerContext (заполняют их
// shell.ts и index.ts; до сборки связки там заглушки, реальные вызовы
// начинаются только после нее). Окно и модальность -- shell.ts, точка
// входа -- index.ts, слои-помощники -- position.ts, queue.ts, lyrics.ts,
// cover.ts, colors.ts, share.ts.

import { EVENTS, STORE } from "../shared/constants";
import { readJSON, writeJSON } from "../shared/storage";
import type { Song } from "../shared/types";

export type RepeatMode = "off" | "all" | "one";

// сырая запись из хранилища до валидации полей
export interface SavedModes {
  repeat?: unknown;
  shuffle?: unknown;
}

// единый контекст связки: статические данные и поздние ссылки
export interface PlayerContext {
  songs: Song[];
  bySrc: Map<string, Song>;
  shell: HTMLElement;

  // движок аудио -- заполняет createCore
  play(src: string, start: number, auto: boolean, nextTab?: string | null, force?: boolean, keepOnPlayError?: boolean, openPlayer?: boolean): void;
  stop(): void;
  finish(): void;
  onToggle(): void;
  step(delta: number, auto?: boolean): void;
  // состав очереди по контексту запуска: scope из data-queue-scope чипа
  setQueue(scope: string | undefined, src: string): void;
  pickNeighbor(delta: number): Song | null;
  advance(delta: number, song: Song, auto?: boolean): void;
  seekFraction(fraction: number): void;
  nudge(seconds: number): void;
  savePosition(): void;
  saveModes(): void;
  cycleRepeatMode(): RepeatMode;
  toggleShuffle(): boolean;
  getModes(): { repeat: RepeatMode; shuffle: boolean };
  applyModes(saved: SavedModes | null): void;
  restoreLast(): void;
  getAudio(): HTMLAudioElement | null;
  getCurrentSrc(): string | null;
  // текущий состав очереди (для отрисовки вкладки «Очередь»)
  getQueue(): string[];
  shareSong(): Song | null;

  // окно и модальность -- заполняет createShell
  expand(): void;
  collapse(): void;
  hidePanel(): void;
  setTab(next: string | undefined): void;
  showToast(text: string): void;
  revealPanel(): void;
  showRestored(time: number): void;
  paintRestored(time: number, duration: number): void;
  resetProgress(): void;
  renderProgress(): void;
  syncPause(paused: boolean): void;
  clearPause(): void;
  swapIn(el: HTMLElement, rise?: number): void;

  // мосты к листовым модулям -- заполняет index.ts
  showSong(song: Song): void;
  lyricsSeek(time: number): void;
  lyricsUpdate(): void;
}

export function createCore(ctx: PlayerContext): void {
  const songs = ctx.songs;
  const bySrc = ctx.bySrc;
  let audio: HTMLAudioElement | null = null;
  let currentSrc: string | null = null;
  let startAt = 0;
  let paused = false;
  let progressTimer: ReturnType<typeof setInterval> | null = null;
  let repeatMode: RepeatMode = "off";
  let shuffleOn = false;
  let history: string[] = [];
  let seeked = false;
  let restored: { src: string; time: number } | null = null; // трек и позиция с прошлого визита
  let saveCounter = 0;
  // очередь текущего контекста запуска (список audio-путей): клик по чипу
  // на examples при активном фильтре ставит в очередь песни категории,
  // из чата-примера -- одну песню; порядок и смена контекста -- setQueue
  let queue: string[] = songs.map(function (song) { return song.audio; });

  // контракт для src/ui/ribbon.ts: события song-audio-start и song-audio-stop
  function emit(kind: "start" | "stop"): void {
    document.dispatchEvent(new CustomEvent(kind === "start" ? EVENTS.audioStart : EVENTS.audioStop));
  }

  function clearTimers(): void {
    if (progressTimer !== null) {
      clearInterval(progressTimer);
      progressTimer = null;
    }
  }

  function chipsFor(src: string): HTMLElement[] {
    return Array.from(document.querySelectorAll<HTMLElement>('[data-audio="' + CSS.escape(src) + '"]'));
  }

  function renderChips(playing: boolean): void {
    if (!currentSrc) return;
    chipsFor(currentSrc).forEach(function (chip) {
      // у фрагмента и полной версии общий audio: активен только чип,
      // чей data-start совпал с запущенной версией
      const active = Number(chip.dataset.start) === startAt;
      chip.classList.toggle("playing", playing && active);
      chip.setAttribute("aria-pressed", playing && active ? "true" : "false");
    });
  }

  function progressTick(): void {
    if (!audio || paused) return;
    ctx.renderProgress();
    ctx.lyricsUpdate();
    // позицию для «продолжить с места» сохраняем примерно раз в 5 секунд
    saveCounter += 1;
    if (saveCounter >= 20) {
      saveCounter = 0;
      savePosition();
    }
  }

  function stop(): void {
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
    ctx.clearPause();
    if (wasPlaying) emit("stop");
  }

  // последний трек и позиция -- для «вернулся, а плеер ждет на паузе»
  function savePosition(): void {
    if (!audio || !currentSrc) return;
    let time = audio.currentTime || 0;
    if (Number.isFinite(audio.duration) && audio.duration > 0 && time > audio.duration - 2) time = 0;
    writeJSON(localStorage, STORE.last, { src: currentSrc, time: time });
  }

  // режимы живут между визитами отдельно от трека: человек не должен
  // выставлять повтор и рандом заново на каждой странице
  function saveModes(): void {
    writeJSON(localStorage, STORE.modes, { repeat: repeatMode, shuffle: shuffleOn });
  }

  function applyModes(saved: SavedModes | null): void {
    if (saved && (saved.repeat === "off" || saved.repeat === "all" || saved.repeat === "one")) {
      repeatMode = saved.repeat;
    }
    if (saved && typeof saved.shuffle === "boolean") {
      shuffleOn = saved.shuffle;
    }
  }

  function restoreLast(): void {
    const saved = readJSON<{ src?: unknown; time?: unknown }>(localStorage, STORE.last);
    if (!saved || !saved.src || typeof saved.src !== "string") return;
    const song = bySrc.get(saved.src);
    if (!song) return;
    const time = Math.max(0, Number(saved.time) || 0);
    restored = { src: saved.src, time: time };
    ctx.showSong(song);
    paused = true;
    ctx.syncPause(true);
    ctx.showRestored(time);
    // длительность известна с сборки: красим прогресс сразу, без проб
    ctx.paintRestored(time, song.duration);
  }

  // song-audio-stop на паузе сознательно не эмитится: лента возобновляет
  // автолистание только на полном конце трека
  function pause(): void {
    if (!audio) return;
    audio.pause();
    paused = true;
    savePosition();
    renderChips(false);
    ctx.syncPause(true);
  }

  function resume(): void {
    if (!audio) return;
    audio.play().catch(function () {
      stop();
    });
    paused = false;
    renderChips(true);
    emit("start");
    ctx.syncPause(false);
  }

  function finish(): void {
    stop();
    ctx.hidePanel();
  }

  function onToggle(): void {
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
  }

  // очередь по контексту запуска: scope -- значение data-queue-scope чипа;
  // видимые (не hidden) чипы того же scope задают состав и порядок очереди
  // (фильтр examples прячет карточки целиком -- очередь следует фильтру;
  // контракт: прятать карточки только через hidden/display:none);
  // дедупликация обязательна: у фрагмента и полной версии один audio-файл,
  // дубль в очереди зацикливает шаффл (do/while по равным элементам).
  // Без scope -- весь каталог. Пустой список не ставим: он сломал бы step()
  function setQueue(scope: string | undefined, src: string): void {
    if (!scope) {
      queue = songs.map(function (song) { return song.audio; });
      return;
    }
    const inScope = Array.from(document.querySelectorAll<HTMLElement>('[data-queue-scope="' + scope + '"] [data-audio], [data-queue-scope="' + scope + '"][data-audio]'))
      .filter(function (chip) { return !chip.hidden && chip.offsetParent !== null; })
      .map(function (chip) { return chip.dataset.audio || ""; })
      .filter(function (audioPath) { return audioPath && bySrc.has(audioPath); });
    const next = inScope.includes(src) ? inScope : [src];
    // смена контекста: история шаффла прошлого scope чужая для новой очереди,
    // иначе shuffle-назад может вернуть песню вне очереди и Next замолчит
    const changed = next.length !== queue.length || next.some(function (srcPath, i) { return srcPath !== queue[i]; });
    if (changed) history = [];
    queue = Array.from(new Set(next));
  }

  function play(src: string, start: number, auto: boolean, nextTab?: string | null, force?: boolean, keepOnPlayError?: boolean, openPlayer?: boolean): void {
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
    ctx.showSong(song);
    if (nextTab) ctx.setTab(nextTab);
    ctx.resetProgress();
    ctx.syncPause(false);
    saveCounter = 0;
    // панель, спрятанная после конца очереди, возвращается на свое место
    ctx.revealPanel();
    // авто-переход очереди не разворачивает свернутую панель
    if (!auto || openPlayer) ctx.expand();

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
      const isLast = queue[queue.length - 1] === currentSrc;
      if (repeatMode === "all" || !isLast) {
        step(1, true);
        return;
      }
      finish();
    });
    el.addEventListener("loadedmetadata", function () {
      if (audio === el) ctx.renderProgress();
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
      ctx.lyricsSeek(startAt);
      // пауза могла наступить, пока трек грузился: не включаем звук вопреки ей
      if (paused) return;
      el.play().catch(function () {
        if (audio !== el) return;
        if (keepOnPlayError) {
          paused = true;
          renderChips(false);
          ctx.syncPause(true);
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

  // сосед по текущей очереди без побочных эффектов: с шаффлом вперед --
  // случайный, назад -- из истории, без шаффла -- по кругу; свайп по обложке
  // подглядывает соседа им же, чтобы подсмотренный и запущенный совпали
  function pickNeighbor(delta: number): Song | null {
    if (!currentSrc) return null;
    const index = queue.indexOf(currentSrc);
    if (index === -1) return null;
    if (shuffleOn && delta > 0 && queue.length > 1) {
      let candidate: string;
      do {
        candidate = queue[Math.floor(Math.random() * queue.length)];
      } while (candidate === currentSrc);
      return bySrc.get(candidate) || null;
    }
    if (shuffleOn && delta < 0 && history.length) {
      return bySrc.get(history[history.length - 1]) || bySrc.get(queue[(index - 1 + queue.length) % queue.length]) || null;
    }
    return bySrc.get(queue[(index + delta + queue.length) % queue.length]) || null;
  }

  // запуск соседа с побочными эффектами истории шаффла
  function advance(delta: number, song: Song, auto?: boolean): void {
    if (shuffleOn && delta > 0 && queue.length > 1) {
      if (!currentSrc) return;
      history.push(currentSrc);
      if (history.length > 50) history.shift();
    } else if (shuffleOn && delta < 0 && history.length) {
      history.pop();
    }
    play(song.audio, 0, auto === true, null, song.audio === currentSrc);
  }

  function step(delta: number, auto?: boolean): void {
    const song = pickNeighbor(delta);
    if (song) advance(delta, song, auto);
  }

  function applySeek(target: number): void {
    if (!audio) return;
    audio.currentTime = target;
    seeked = true;
    ctx.renderProgress();
    ctx.lyricsSeek(target);
  }

  // перемотка драгом по бару: доля уже посчитана в shell по clientX
  function seekFraction(fraction: number): void {
    if (!audio) return;
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      applySeek(fraction * audio.duration);
    }
  }

  function nudge(seconds: number): void {
    if (!audio) return;
    applySeek(Math.max(0, audio.currentTime + seconds));
  }

  function cycleRepeatMode(): RepeatMode {
    repeatMode = repeatMode === "off" ? "all" : repeatMode === "all" ? "one" : "off";
    return repeatMode;
  }

  function toggleShuffle(): boolean {
    shuffleOn = !shuffleOn;
    return shuffleOn;
  }

  function getModes(): { repeat: RepeatMode; shuffle: boolean } {
    return { repeat: repeatMode, shuffle: shuffleOn };
  }

  function getAudio(): HTMLAudioElement | null {
    return audio;
  }

  function getCurrentSrc(): string | null {
    return currentSrc;
  }

  function getQueue(): string[] {
    return queue;
  }

  function shareSong(): Song | null {
    // до первого плея после перезагрузки текущий трек -- restored
    return bySrc.get(currentSrc || "") ?? (restored ? bySrc.get(restored.src) ?? null : null);
  }

  // страховка: позиция трека сохраняется и при уходе со страницы
  window.addEventListener("beforeunload", savePosition);
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) savePosition();
  });

  // поздние ссылки движка в общем контексте
  ctx.play = play;
  ctx.stop = stop;
  ctx.finish = finish;
  ctx.onToggle = onToggle;
  ctx.step = step;
  ctx.setQueue = setQueue;
  ctx.pickNeighbor = pickNeighbor;
  ctx.advance = advance;
  ctx.seekFraction = seekFraction;
  ctx.nudge = nudge;
  ctx.savePosition = savePosition;
  ctx.saveModes = saveModes;
  ctx.cycleRepeatMode = cycleRepeatMode;
  ctx.toggleShuffle = toggleShuffle;
  ctx.getModes = getModes;
  ctx.applyModes = applyModes;
  ctx.restoreLast = restoreLast;
  ctx.getAudio = getAudio;
  ctx.getCurrentSrc = getCurrentSrc;
  ctx.getQueue = getQueue;
  ctx.shareSong = shareSong;
}
