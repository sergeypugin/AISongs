// Оболочка плеера: плавающая панель -- один элемент, бар (можно перетащить
// за грип) разворачивается в окно с вкладками «О треке / Текст / Очередь»
// (классы on/open). Здесь окно и модальность мобильной ветки: лочка
// скролла, ловушка Tab, вертикальные свайпы, тост, режимные кнопки
// повтора/шаффла и отрисовка прогресса. Движок аудио -- core.ts, точка
// входа и склейка листовых модулей -- index.ts.

import {
  CLICK_GUARD_MS,
  MOBILE_QUERY,
  STORE,
  SWIPE_COMMIT,
  SWIPE_DOMINANCE,
  SWIPE_HORIZONTAL,
  SWIPE_START
} from "../shared/constants";
import { formatTime } from "../shared/format";
import { prefersReducedMotion } from "../shared/motion";
import { readJSON } from "../shared/storage";
import type { Song } from "../shared/types";
import type { PlayerContext, SavedModes } from "./core";

// подписи режимов: тултипы кнопок и тосты берут строки отсюда
const MODE_LABELS = {
  repeat: { off: "Без повтора", all: "Повтор очереди", one: "Повтор трека" },
  shuffle: { on: "Случайный порядок", off: "По порядку" },
  // тултип шаффла показывает режим, который включится по клику
  shuffleTip: { on: "По порядку", off: "Случайный порядок" }
} as const;

// минимальные контракты листовых модулей, используемые оболочкой
export interface PositionApi {
  placeHome(): void;
  expandPlace(): void;
  swipeFollow(px: number, toOpen: boolean): number;
  swipeReset(toOpen: boolean): void;
}

export interface QueueApi {
  render(current: string | null, queueSrcs?: string[]): void;
  update(current: string | null, queueSrcs?: string[]): void;
}

export interface LyricsApi {
  render(song: Song): void;
  update(): void;
  seek(time: number): void;
  // скролл к активной строке без смены строки: при показе вкладки «Текст",
  // иначе подсветка ждёт следующей строки и текст проматывается не туда
  reveal(): void;
}

// DOM-ссылки, собранные в index.ts
export interface ShellElements {
  position: PositionApi;
  queue: QueueApi;
  lyrics: LyricsApi;
  titles: HTMLElement[];
  whoEl: HTMLElement;
  fills: HTMLElement[];
  toggles: HTMLElement[];
  currentEl: HTMLElement;
  totalEl: HTMLElement;
  miniTimeEl: HTMLElement;
  barEl: HTMLElement;
  toastEl: HTMLElement;
  minibar: HTMLElement;
  topBar: HTMLElement;
  full: HTMLElement;
  coverBox: HTMLElement;
  inertTargets: HTMLElement[];
  tabs: HTMLElement[];
  stages: HTMLElement[];
  repeatBtns: HTMLElement[];
  shuffleBtns: HTMLElement[];
  queueBtns: HTMLElement[];
  expandBtns: HTMLElement[];
  lyricsBtns: HTMLElement[];
  prevEl: HTMLElement;
  nextEl: HTMLElement;
}

export function createShell(ctx: PlayerContext, e: ShellElements): void {
  const {
    position, queue, lyrics, fills, toggles, currentEl,
    totalEl, miniTimeEl, barEl, toastEl, minibar, topBar, full, coverBox,
    inertTargets, tabs, stages, repeatBtns, shuffleBtns, queueBtns,
    expandBtns, lyricsBtns, prevEl, nextEl
  } = e;
  const shell = ctx.shell;
  // мобильная ветка плеера: условие -- строка MOBILE_QUERY из
  // src/shared/constants.ts, css переключается классом is-mobile на панели
  const mobile = window.matchMedia(MOBILE_QUERY);
  const syncMobile = function (): void {
    shell.classList.toggle("is-mobile", mobile.matches);
  };
  syncMobile();
  mobile.addEventListener("change", syncMobile);
  // подрастание бара при наведении: css-класс вместо :has, который
  // старые ТВ-браузеры не умеют; на тачах жест не нужен
  const hoverMedia = window.matchMedia("(hover: hover)");
  let lastFocus: HTMLElement | null = null; // куда вернуть фокус при сворачивании модалки
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  let clickGuard: ReturnType<typeof setTimeout> | null = null;

  // мягкая смена текста и вкладок: короткий въезд вместо мгновенной подмены
  function swapIn(el: HTMLElement, rise?: number): void {
    if (!el.animate) return;
    if (prefersReducedMotion()) return;
    el.animate(
      [{ opacity: 0, transform: "translateY(" + (rise || 5) + "px)" }, { opacity: 1, transform: "none" }],
      { duration: 240, easing: "ease-out" }
    );
  }

  function renderProgress(): void {
    const a = ctx.getAudio();
    if (!a) return;
    const duration = Number.isFinite(a.duration) ? a.duration : 0;
    const progress = duration > 0 ? Math.max(0, Math.min(1, a.currentTime / duration)) : 0;
    fills.forEach(function (fill) {
      fill.style.width = (progress * 100).toFixed(1) + "%";
    });
    miniTimeEl.textContent = formatTime(a.currentTime) + " / " + formatTime(duration);
    barEl.setAttribute("aria-valuenow", String(Math.round(progress * 100)));
    currentEl.textContent = formatTime(a.currentTime);
    if (duration > 0) totalEl.textContent = formatTime(duration);
  }

  function resetProgress(): void {
    totalEl.textContent = "0:00";
    currentEl.textContent = "0:00";
    fills.forEach(function (fill) {
      fill.style.width = "0%";
    });
    miniTimeEl.textContent = "0:00 / 0:00";
  }

  function syncPause(paused: boolean): void {
    shell.classList.toggle("paused", paused);
    const label = paused ? "Продолжить" : "Пауза";
    toggles.forEach(function (btn) {
      btn.setAttribute("aria-label", label);
    });
  }

  function clearPause(): void {
    shell.classList.remove("paused");
  }

  function showToast(text: string): void {
    toastEl.textContent = text;
    toastEl.classList.add("show");
    if (toastTimer !== null) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastTimer = null;
      toastEl.classList.remove("show");
    }, 1400);
  }

  function expand(): void {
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
  function restoreFocus(): void {
    if (!lastFocus) return;
    const el = lastFocus;
    lastFocus = null;
    if (el.isConnected) el.focus({ preventScroll: true });
  }

  function collapse(): void {
    shell.classList.remove("open");
    position.placeHome();
    saveOpen(false);
    syncScrollLock();
    restoreFocus();
  }

  // класс на body дублирует .on на панели: им пользуется css страницы
  // (футер и кнопка «наверх»), :has старые ТВ-браузеры не умеют
  function setPanelOn(value: boolean): void {
    shell.classList.toggle("on", value);
    document.body.classList.toggle("player-on", value);
  }

  // панельная часть завершения: прячем панель целиком (звуковую делает core)
  function hidePanel(): void {
    shell.classList.remove("open");
    setPanelOn(false);
    saveOpen(false);
    syncScrollLock();
    restoreFocus();
  }

  // развернутость окна -- вид в рамках вкладки: перезагрузки и переходы
  // помнят, новый визит начинается с бара (sessionStorage, не localStorage)
  function saveOpen(open: boolean): void {
    try {
      sessionStorage.setItem(STORE.open, open ? "1" : "0");
    } catch {
      /* приватный режим -- переживем */
    }
  }

  // панель, спрятанная после конца очереди, возвращается на свое место
  function revealPanel(): void {
    if (!shell.classList.contains("on")) position.placeHome();
    setPanelOn(true);
  }

  // режимы восстанавливаются из хранилища, затем применяются к движку
  function restoreModes(): void {
    const saved = readJSON<SavedModes>(localStorage, STORE.modes);
    ctx.applyModes(saved);
    syncModes();
  }

  // фулскрин-окно на телефоне -- модалка: лочим документ, чтобы страница
  // не листалась из-под панели, а адресная строка не дергала 100dvh;
  // окно объявляется диалогом, фон уходит в inert -- таб и скринридер
  // не протекают на страницу под панелью
  function syncScrollLock(): void {
    const lock = shell.classList.contains("open") && mobile.matches;
    document.documentElement.classList.toggle("player-lock", lock);
    if (lock) full.setAttribute("aria-modal", "true");
    else full.removeAttribute("aria-modal");
    inertTargets.forEach(function (el) { el.inert = lock; });
  }

  mobile.addEventListener("change", syncScrollLock);

  // ловушка фокуса модального окна на мобильной ветке: фон уже в inert,
  // но таб с крайних контролей уходил бы за пределы документа --
  // заворачиваем по кругу; на десктопе панель немодальна и не мешает
  full.addEventListener("keydown", function (event) {
    if (event.key !== "Tab") return;
    if (!shell.classList.contains("open") || !mobile.matches) return;
    const focusables = Array.from(full.querySelectorAll<HTMLElement>("button, [href], input, select, textarea, [tabindex]")).filter(function (el) {
      return el.tabIndex >= 0 && !("disabled" in el && el.disabled) && el.getClientRects().length > 0;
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
  // в cover.ts. Без pointer capture: перехват указателя ломает
  // клики по кнопкам внутри зоны; после реального перетаскивания клик
  // гасится, чтобы панель не раскрыла повторно
  function swallowClick(): void {
    if (clickGuard !== null) return;
    function eat(event: Event): void {
      window.removeEventListener("click", eat, true);
      clickGuard = null;
      event.stopPropagation();
      event.preventDefault();
    }
    window.addEventListener("click", eat, true);
    clickGuard = setTimeout(function () {
      clickGuard = null;
      window.removeEventListener("click", eat, true);
    }, CLICK_GUARD_MS);
  }

  function onSwipePanel(el: HTMLElement, toOpen: boolean): void {
    let pid: number | null = null;
    let startX = 0;
    let startY = 0;
    let active = false;
    let progress = 0;
    el.addEventListener("pointerdown", function (event) {
      if (event.pointerType !== "touch" || !mobile.matches) return;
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
    function detach(): void {
      document.removeEventListener("pointermove", track);
      document.removeEventListener("pointerup", end);
      document.removeEventListener("pointercancel", cancel);
    }
    function track(event: PointerEvent): void {
      if (event.pointerId !== pid) return;
      const dx = Math.abs(event.clientX - startX);
      const dy = event.clientY - startY;
      const px = toOpen ? -dy : dy;
      if (!active) {
        // горизонтальный жест не наш: отпускаем
        if (dx > SWIPE_HORIZONTAL && dx > Math.abs(dy) * SWIPE_DOMINANCE) {
          pid = null;
          detach();
          return;
        }
        if (px < SWIPE_START || px <= dx * SWIPE_DOMINANCE) return;
        active = true;
        // класс и промежуточная геометрия -- как при драге за грип:
        // без плавности, панель следует за пальцем
        shell.classList.add("dragging");
      }
      progress = position.swipeFollow(px, toOpen);
    }
    function end(event: PointerEvent): void {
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
    function cancel(event: PointerEvent): void {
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

  if (hoverMedia.matches) {
    minibar.addEventListener("mouseenter", function () {
      shell.classList.add("hover-grow");
    });
    minibar.addEventListener("mouseleave", function () {
      shell.classList.remove("hover-grow");
    });
  }

  function showRestored(time: number): void {
    // было ли окно развернуто: на новом визите возвращаем тот же вид
    setPanelOn(true);
    miniTimeEl.textContent = formatTime(time);
    fills.forEach(function (fill) {
      fill.style.width = "0%";
    });
    let reopen = false;
    try {
      reopen = sessionStorage.getItem(STORE.open) === "1";
    } catch {
      /* приватный режим -- оставляем бар */
    }
    if (reopen) expand();
  }

  function paintRestored(time: number, duration: number): void {
    totalEl.textContent = formatTime(duration);
    miniTimeEl.textContent = formatTime(time) + " / " + formatTime(duration);
    const fraction = Math.max(0, Math.min(1, time / duration));
    fills.forEach(function (fill) {
      fill.style.width = (fraction * 100).toFixed(1) + "%";
    });
  }

  // вкладки окна: обложка, текст или очередь
  function setTab(next: string | undefined): void {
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
      queue.render(ctx.getCurrentSrc(), ctx.getQueue());
    }
    if (next === "lyrics") lyrics.reveal();
  }

  // режимы: повтор -- цикл off -> вся очередь -> текущий трек, шаффл --
  // тумблер; кнопки задублированы (hover-ряд бара и окно), синхронизируем все

  function syncModes(): void {
    const modes = ctx.getModes();
    repeatBtns.forEach(function (btn) {
      btn.dataset.mode = modes.repeat;
      btn.dataset.tip = MODE_LABELS.repeat[modes.repeat];
      btn.setAttribute("aria-pressed", modes.repeat !== "off" ? "true" : "false");
    });
    shuffleBtns.forEach(function (btn) {
      btn.dataset.on = modes.shuffle ? "true" : "false";
      btn.dataset.tip = modes.shuffle ? MODE_LABELS.shuffleTip.on : MODE_LABELS.shuffleTip.off;
      btn.setAttribute("aria-pressed", modes.shuffle ? "true" : "false");
    });
  }

  function cycleRepeat(): void {
    const mode = ctx.cycleRepeatMode();
    syncModes();
    ctx.saveModes();
    showToast(MODE_LABELS.repeat[mode]);
  }

  repeatBtns.forEach(function (btn) {
    btn.addEventListener("click", cycleRepeat);
  });

  shuffleBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      const on = ctx.toggleShuffle();
      syncModes();
      ctx.saveModes();
      showToast(MODE_LABELS.shuffle[on ? "on" : "off"]);
    });
  });

  queueBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      expand();
      setTab("queue");
    });
  });

  expandBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      expand();
    });
  });

  lyricsBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      expand();
      setTab("lyrics");
    });
  });

  tabs.forEach(function (btn) {
    btn.addEventListener("click", function () {
      setTab(btn.dataset.playerTab);
    });
  });

  document.addEventListener("click", function (event) {
    if (!(event.target instanceof Element)) return;

    const close = event.target.closest("[data-player-close]");
    if (close) {
      ctx.finish();
      return;
    }

    // Скрыть из бара: убрать панель вместе со звуком (как Х в шапке окна)
    const hide = event.target.closest("[data-player-hide]");
    if (hide) {
      ctx.finish();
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

    const chip = event.target.closest<HTMLElement>("[data-audio]");
    if (!chip) return;
    event.preventDefault();

    // очередь по контексту запуска: ближайший scope чипа (лента, examples
    // с фильтром, чат) или весь каталог
    ctx.setQueue(chip.closest("[data-queue-scope]")?.getAttribute("data-queue-scope") || undefined, chip.dataset.audio || "");
    ctx.play(chip.dataset.audio || "", Number.parseFloat(chip.dataset.start || "0") || 0, false, "about");
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && shell.classList.contains("open")) collapse();
  });

  toggles.forEach(function (btn) {
    btn.addEventListener("click", function () {
      ctx.onToggle();
    });
  });

  prevEl.addEventListener("click", function () {
    ctx.step(-1);
  });
  nextEl.addEventListener("click", function () {
    ctx.step(1);
  });

  // бар не кнопка: Enter и пробел разворачивают вручную
  minibar.addEventListener("keydown", function (event) {
    if (event.target !== minibar) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    expand();
  });

  function seekTo(clientX: number): void {
    if (!ctx.getAudio()) return;
    const rect = barEl.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    ctx.seekFraction(fraction);
  }

  barEl.addEventListener("pointerdown", function (event) {
    if (!ctx.getAudio()) return;
    const pid = event.pointerId;
    barEl.setPointerCapture(pid);
    seekTo(event.clientX);
    function onMove(moveEvent: PointerEvent): void {
      if (moveEvent.pointerId !== pid) return;
      seekTo(moveEvent.clientX);
    }
    function onUp(upEvent: PointerEvent): void {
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
    if (!ctx.getAudio()) return;
    const skip = event.key === "ArrowRight" ? 5 : event.key === "ArrowLeft" ? -5 : 0;
    if (!skip) return;
    event.preventDefault();
    ctx.nudge(skip);
  });

  restoreModes();

  // поздние ссылки оболочки в общем контексте
  ctx.expand = expand;
  ctx.collapse = collapse;
  ctx.hidePanel = hidePanel;
  ctx.setTab = setTab;
  ctx.showToast = showToast;
  ctx.revealPanel = revealPanel;
  ctx.showRestored = showRestored;
  ctx.paintRestored = paintRestored;
  ctx.resetProgress = resetProgress;
  ctx.renderProgress = renderProgress;
  ctx.syncPause = syncPause;
  ctx.clearPause = clearPause;
  ctx.swapIn = swapIn;
}
