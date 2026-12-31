// Точка входа плеера: гвард наличия разметки, разбор songs-data, сбор
// DOM-ссылок, фабрики листовых модулей и склейка слоев через общий
// контекст. Движок аудио -- core.ts, окно и модальность -- shell.ts,
// слои-помощники -- position.ts, queue.ts, lyrics.ts, cover.ts,
// colors.ts, share.ts.

import { FALLBACK_COVER } from "../shared/constants";
import { requireEl, requireAll } from "../shared/dom";
import { formatTime } from "../shared/format";
import type { Song } from "../shared/types";
import { applyCoverColors } from "./colors";
import { createCover } from "./cover";
import { createLyrics } from "./lyrics";
import { createPosition } from "./position";
import { createQueue } from "./queue";
import { createShare } from "./share";
import { createCore, type PlayerContext } from "./core";
import { createShell } from "./shell";

function notWired(): never {
  throw new Error("Метод контекста плеера вызван до сборки слоев (createCore/createShell)");
}

main();

function main(): void {
  const dataEl = document.getElementById("songs-data");
  const shell = document.querySelector<HTMLElement>("[data-player]");
  if (!dataEl || !shell) return;

  let songs: Song[];
  try {
    songs = JSON.parse(dataEl.textContent ?? "") as Song[];
  } catch {
    // пустой или битый songs-data -- модуль просто не запускается
    return;
  }
  const bySrc = new Map(songs.map(function (song) { return [song.audio, song] as const; }));

  const titles = requireAll<HTMLElement>(shell, "[data-player-title]");
  const whoEl = requireEl<HTMLElement>(shell, "[data-player-who]");
  const coverEl = requireEl<HTMLImageElement>(shell, "[data-player-cover]");
  const coverBox = requireEl<HTMLElement>(shell, ".player-cover-box");
  const fills = requireAll<HTMLElement>(shell, "[data-player-fill]");
  const toggles = requireAll<HTMLElement>(shell, "[data-player-toggle]");
  const currentEl = requireEl<HTMLElement>(shell, "[data-player-current]");
  const totalEl = requireEl<HTMLElement>(shell, "[data-player-total]");
  const miniTimeEl = requireEl<HTMLElement>(shell, "[data-player-mini-time]");
  const barEl = requireEl<HTMLElement>(shell, "[data-player-bar]");
  const lyricsEl = requireEl<HTMLElement>(shell, "[data-player-lyrics]");
  const toastEl = requireEl<HTMLElement>(shell, "[data-player-toast]");
  const minibar = requireEl<HTMLElement>(shell, "[data-player-minibar]");
  const grip = requireEl<HTMLElement>(shell, "[data-player-grip]");
  const windowGrip = requireEl<HTMLElement>(shell, "[data-player-grip-window]");
  const full = requireEl<HTMLElement>(shell, ".player-full");
  const topBar = requireEl<HTMLElement>(shell, ".player-top");
  // фон под модальным окном телефона: все дети body, кроме самой панели
  const inertTargets = Array.from(document.body.children).filter(function (el): el is HTMLElement {
    return el instanceof HTMLElement && el.tagName !== "SCRIPT" && el !== shell && !el.contains(shell);
  });
  const queueEl = requireEl<HTMLElement>(shell, "[data-player-queue]");
  const tabs = requireAll<HTMLElement>(shell, "[data-player-tab]");
  const stages = requireAll<HTMLElement>(shell, "[data-player-stage]");
  const repeatBtns = requireAll<HTMLElement>(shell, "[data-player-repeat]");
  const shuffleBtns = requireAll<HTMLElement>(shell, "[data-player-shuffle]");
  const queueBtns = requireAll<HTMLElement>(shell, "[data-player-queue-open]");
  const expandBtns = requireAll<HTMLElement>(shell, "[data-player-expand]");
  const lyricsBtns = requireAll<HTMLElement>(shell, "[data-player-lyrics-open]");
  const prevEl = requireEl<HTMLElement>(shell, "[data-player-prev]");
  const nextEl = requireEl<HTMLElement>(shell, "[data-player-next]");
  const shareEl = shell.querySelector<HTMLElement>("[data-player-share]");

  // единый контекст связки; до сборки слоев в полях заглушки, которые
  // бросают: до склейки реальных вызовов быть не должно, и промах
  // секции сборки станет громкой ошибкой, а не тихим отказом
  const ctx: PlayerContext = {
    songs: songs,
    bySrc: bySrc,
    shell: shell,
    play: notWired,
    stop: notWired,
    finish: notWired,
    onToggle: notWired,
    step: notWired,
    pickNeighbor: notWired,
    advance: notWired,
    seekFraction: notWired,
    nudge: notWired,
    savePosition: notWired,
    saveModes: notWired,
    cycleRepeatMode: notWired,
    toggleShuffle: notWired,
    getModes: notWired,
    applyModes: notWired,
    restoreLast: notWired,
    getAudio: notWired,
    getCurrentSrc: notWired,
    shareSong: notWired,
    expand: notWired,
    collapse: notWired,
    hidePanel: notWired,
    setTab: notWired,
    showToast: notWired,
    revealPanel: notWired,
    showRestored: notWired,
    paintRestored: notWired,
    resetProgress: notWired,
    renderProgress: notWired,
    syncPause: notWired,
    clearPause: notWired,
    swapIn: notWired,
    showSong: notWired,
    lyricsSeek: notWired,
    lyricsUpdate: notWired
  };

  createCore(ctx);

  const position = createPosition(shell, grip, windowGrip);
  const queue = createQueue(queueEl, songs, {
    fallbackCover: FALLBACK_COVER,
    formatTime: formatTime,
    onPick: function (song) {
      ctx.play(song.audio, 0, false, "queue");
    }
  });
  const lyrics = createLyrics(lyricsEl, shell, function () {
    return ctx.getAudio();
  }, function () {
    ctx.renderProgress();
  });
  const coverView = createCover(coverBox, coverEl, {
    fallbackCover: FALLBACK_COVER,
    getNeighbor: function (delta) {
      return ctx.pickNeighbor(delta);
    },
    onAdvance: function (delta, song) {
      ctx.advance(delta, song);
    }
  });

  createShare(shareEl, {
    // до первого плея после перезагрузки текущий трек -- restored
    getSong: function () { return ctx.shareSong(); },
    toast: function (text) { ctx.showToast(text); }
  });

  createShell(ctx, {
    position: position,
    queue: queue,
    lyrics: lyrics,
    titles: titles,
    whoEl: whoEl,
    fills: fills,
    toggles: toggles,
    currentEl: currentEl,
    totalEl: totalEl,
    miniTimeEl: miniTimeEl,
    barEl: barEl,
    toastEl: toastEl,
    minibar: minibar,
    topBar: topBar,
    full: full,
    coverBox: coverBox,
    inertTargets: inertTargets,
    tabs: tabs,
    stages: stages,
    repeatBtns: repeatBtns,
    shuffleBtns: shuffleBtns,
    queueBtns: queueBtns,
    expandBtns: expandBtns,
    lyricsBtns: lyricsBtns,
    prevEl: prevEl,
    nextEl: nextEl
  });

  // смена отображаемого трека: заголовки, обложка, текст и очередь
  ctx.showSong = function (song) {
    titles.forEach(function (el) {
      el.textContent = song.title;
      ctx.swapIn(el);
    });
    whoEl.textContent = song.who;
    ctx.swapIn(whoEl);
    lyrics.render(song);
    const cover = song.cover || FALLBACK_COVER;
    coverView.set(cover);
    applyCoverColors(cover);
    queue.update(ctx.getCurrentSrc());
  };
  ctx.lyricsSeek = function (time) {
    lyrics.seek(time);
  };
  ctx.lyricsUpdate = function () {
    lyrics.update();
  };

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
  if (linkedSong) ctx.play(linkedSong.audio, 0, true, "about", false, true, true);
  else ctx.restoreLast();
}
