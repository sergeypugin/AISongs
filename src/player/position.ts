// Позиция плавающей панели: размещение бара и окна, перетаскивание за
// грип, сохранение позиции в localStorage. Геометрия панели в css читает
// переменные --panel-*, выставленные ниже из src/shared/constants.ts.
// Панель всегда стоит на якоре по нижнему краю (inline left/bottom):
// при наведении она подрастает вверх, а ряд музыки не уезжает вниз.

import {
  BAR_H,
  BAR_W,
  MOBILE_QUERY,
  OPEN_H,
  OPEN_W,
  PANEL_MARGIN,
  PANEL_RADIUS,
  STORE
} from "../shared/constants";
import { readJSON, writeJSON } from "../shared/storage";

interface Pos {
  x: number;
  b: number;
}

interface Size {
  w: number;
  h: number;
}

export function createPosition(shell: HTMLElement, grip: HTMLElement, windowGrip: HTMLElement): {
  placeHome(height?: number): void;
  expandPlace(): void;
  swipeFollow(px: number, toOpen: boolean): number;
  swipeReset(toOpen: boolean): void;
} {
  let barPos: Pos | null = null;
  let winPos: Pos | null = null;

  // панель скрыта до включения JS, поэтому константы можно отдать в css
  // переменными без фолбэков: px-дублей в css быть не должно
  const style = shell.style;
  style.setProperty("--bar-w", BAR_W + "px");
  style.setProperty("--bar-h", BAR_H + "px");
  style.setProperty("--open-w", OPEN_W + "px");
  style.setProperty("--open-h", OPEN_H + "px");
  style.setProperty("--panel-margin", PANEL_MARGIN + "px");
  style.setProperty("--panel-radius", PANEL_RADIUS + "px");

  function isMobile(): boolean {
    return window.matchMedia(MOBILE_QUERY).matches;
  }

  // клиентская ширина/высота: без полосы прокрутки, как контентная
  // колонка страницы -- панель не должна на нее наползать
  function viewSize(): Size {
    const doc = document.documentElement;
    return { w: doc.clientWidth, h: doc.clientHeight };
  }

  function barSize(): Size {
    return {
      w: isMobile() ? viewSize().w - PANEL_MARGIN * 2 : Math.min(BAR_W, viewSize().w - PANEL_MARGIN * 2),
      h: BAR_H
    };
  }

  function openSize(): Size {
    return {
      w: isMobile() ? viewSize().w : Math.min(OPEN_W, viewSize().w - PANEL_MARGIN * 2),
      h: isMobile() ? viewSize().h : Math.min(OPEN_H, viewSize().h - PANEL_MARGIN * 2)
    };
  }

  // x и b -- отступы слева и снизу; top всегда сбрасывается
  function place(x: number, b: number): void {
    shell.style.left = Math.round(x) + "px";
    shell.style.bottom = Math.round(b) + "px";
    shell.style.top = "";
  }

  function clampPos(x: number, b: number, w: number, h: number): Pos {
    const maxX = Math.max(PANEL_MARGIN, viewSize().w - w - PANEL_MARGIN);
    const maxB = Math.max(PANEL_MARGIN, viewSize().h - h - PANEL_MARGIN);
    return {
      x: Math.min(Math.max(PANEL_MARGIN, x), maxX),
      b: Math.min(Math.max(PANEL_MARGIN, b), maxB)
    };
  }

  // height -- фактическая высота бара: при hover панель подрастает до 130px
  function placeBar(pos: Pos, height?: number): void {
    const p = clampPos(pos.x, pos.b, barSize().w, height || barSize().h);
    place(p.x, p.b);
    barPos = p;
  }

  function defaultBarPos(): Pos {
    return {
      x: viewSize().w - barSize().w - PANEL_MARGIN,
      b: PANEL_MARGIN
    };
  }

  // окно раскрывается на сохраненном месте (если окно таскали) или по
  // центру экрана, края поджимаются
  function expandPlace(): void {
    const size = openSize();
    if (isMobile()) {
      place(0, 0);
      return;
    }
    if (winPos) {
      const p = clampPos(winPos.x, winPos.b, size.w, size.h);
      winPos = p;
      place(p.x, p.b);
      return;
    }
    const rect = shell.getBoundingClientRect();
    const x = Math.min(
      Math.max(PANEL_MARGIN, rect.left + rect.width / 2 - size.w / 2),
      viewSize().w - size.w - PANEL_MARGIN
    );
    place(x, Math.max(PANEL_MARGIN, (viewSize().h - size.h) / 2));
  }

  // бар встает на сохраненное место (или в правый нижний угол по умолчанию);
  // на мобильных сохраненная на десктопе позиция не применяется
  function placeHome(height?: number): void {
    placeBar(isMobile() ? defaultBarPos() : (barPos || defaultBarPos()), height);
  }

  const savedBar = readJSON<Pos>(localStorage, STORE.pos);
  if (savedBar && Number.isFinite(savedBar.x) && Number.isFinite(savedBar.b) && !isMobile()) placeBar(savedBar);
  else placeBar(defaultBarPos());

  // окно таскает отдельно от бара и помнит свое место между визитами
  const savedWin = readJSON<Pos>(localStorage, STORE.win);
  if (savedWin && Number.isFinite(savedWin.x) && Number.isFinite(savedWin.b)) {
    winPos = { x: savedWin.x, b: savedWin.b };
  }

  window.addEventListener("resize", function () {
    if (shell.classList.contains("open")) expandPlace();
    else placeHome();
  });

  // перетаскивание за грип: только мышь, на тач-устройствах грип скрыт
  grip.addEventListener("pointerdown", function (event) {
    if (event.pointerType === "touch") return;
    event.preventDefault();
    const rect = shell.getBoundingClientRect();
    const dx = event.clientX - rect.left;
    const startB = viewSize().h - rect.bottom;
    const startY = event.clientY;
    let moved = false;
    grip.setPointerCapture(event.pointerId);
    shell.classList.add("dragging");
    function onMove(moveEvent: PointerEvent): void {
      moved = true;
      placeBar({
        x: moveEvent.clientX - dx,
        b: startB - (moveEvent.clientY - startY)
      }, shell.offsetHeight);
    }
    function onUp(): void {
      grip.removeEventListener("pointermove", onMove);
      grip.removeEventListener("pointerup", onUp);
      grip.removeEventListener("pointercancel", onUp);
      shell.classList.remove("dragging");
      // панель -- один объект: бар реально перетащили -- позиция окна
      // забыта, развернутое окно центрируется от нового места бара;
      // клик по грипу без движения место окна хранит
      try {
        if (moved) {
          winPos = null;
          localStorage.removeItem(STORE.win);
        }
        writeJSON(localStorage, STORE.pos, barPos);
      } catch {
        /* приватный режим -- переживем */
      }
    }
    grip.addEventListener("pointermove", onMove);
    grip.addEventListener("pointerup", onUp);
    grip.addEventListener("pointercancel", onUp);
  });

  // перетаскивание развернутого окна за верхнюю хваталку: у окна свое
  // сохраненное место (player-pos-open), но панель -- один объект:
  // после драга окна бар наследует его место при сворачивании
  windowGrip.addEventListener("pointerdown", function (event) {
    if (event.pointerType === "touch") return;
    if (!shell.classList.contains("open")) return;
    event.preventDefault();
    const rect = shell.getBoundingClientRect();
    const dx = event.clientX - rect.left;
    const startB = viewSize().h - rect.bottom;
    const startY = event.clientY;
    windowGrip.setPointerCapture(event.pointerId);
    shell.classList.add("dragging");
    function onMove(moveEvent: PointerEvent): void {
      const size = openSize();
      winPos = clampPos(moveEvent.clientX - dx, startB - (moveEvent.clientY - startY), size.w, size.h);
      place(winPos.x, winPos.b);
      // панель -- один объект: окно перетащили -- бар при сворачивании
      // встанет на то же место, а не уедет обратно
      barPos = clampPos(winPos.x, winPos.b, barSize().w, barSize().h);
    }
    function onUp(): void {
      windowGrip.removeEventListener("pointermove", onMove);
      windowGrip.removeEventListener("pointerup", onUp);
      windowGrip.removeEventListener("pointercancel", onUp);
      shell.classList.remove("dragging");
      writeJSON(localStorage, STORE.win, winPos);
      writeJSON(localStorage, STORE.pos, barPos);
    }
    windowGrip.addEventListener("pointermove", onMove);
    windowGrip.addEventListener("pointerup", onUp);
    windowGrip.addEventListener("pointercancel", onUp);
  });

  // непрерывный вертикальный свайп мобильной ветки: панель следует за
  // следование за пальцем между геометрией бара и окна (промежуточная поза при
  // удержании); px -- смещение к цели, возвращает прогресс 0..1.
  // Размеры состояний -- те же, что считают placeHome/expandPlace
  function swipeFollow(px: number, toOpen: boolean): number {
    if (!isMobile()) return 0;
    const size = viewSize();
    const bar = barSize();
    const travel = Math.max(1, size.h - bar.h);
    const f = Math.max(0, Math.min(1, px / travel));
    const mix = function (a: number, b: number): number {
      return Math.round(a + (b - a) * f);
    };
    const fromLeft = toOpen ? PANEL_MARGIN : 0;
    const toLeft = toOpen ? 0 : PANEL_MARGIN;
    const fromBottom = toOpen ? PANEL_MARGIN : 0;
    const toBottom = toOpen ? 0 : PANEL_MARGIN;
    const fromWidth = toOpen ? bar.w : size.w;
    const toWidth = toOpen ? size.w : bar.w;
    shell.style.left = mix(fromLeft, toLeft) + "px";
    shell.style.bottom = mix(fromBottom, toBottom) + "px";
    shell.style.width = mix(fromWidth, toWidth) + "px";
    shell.style.height = mix(bar.h, size.h) + "px";
    // бар скруглен на PANEL_RADIUS, мобильное окно стоит в ноль
    shell.style.borderRadius = Math.round(PANEL_RADIUS * (toOpen ? 1 - f : f)) + "px";
    return f;
  }

  // сброс промежуточной геометрии: панель возвращается под управление
  // классов (исходное для жеста состояние); transition в css доводит ее
  // и до цели, если жест довели
  function swipeReset(toOpen: boolean): void {
    shell.style.width = "";
    shell.style.height = "";
    shell.style.borderRadius = "";
    if (toOpen) placeHome();
    else expandPlace();
  }

  return { placeHome, expandPlace, swipeFollow, swipeReset };
}
