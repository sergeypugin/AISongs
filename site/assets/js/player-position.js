// Позиция плавающей панели: размещение бара и окна, перетаскивание за
// грип, сохранение позиции в localStorage. Размеры состояний держатся
// синхронно с player.css (бар 400px/72px, окно 460px/640px).
// Панель всегда стоит на якоре по нижнему краю (inline left/bottom):
// при наведении она подрастает вверх, а ряд музыки не уезжает вниз.

const POS_KEY = "player-pos";
const WIN_KEY = "player-pos-open";
const MARGIN = 16;

// мобильная ветка плеера: задублено с player.css, player-window.css,
// player-stage.css и player.js -- менять синхронно
const MOBILE_QUERY =
  "(width <= 560px), (pointer: coarse) and (width <= 640px), (pointer: coarse) and (height <= 560px)";

export function createPosition(shell, grip, windowGrip) {
  let barPos = null;
  let winPos = null;

  function isMobile() {
    return window.matchMedia(MOBILE_QUERY).matches;
  }

  // клиентская ширина/высота: без полосы прокрутки, как контентная
  // колонка страницы -- панель не должна на нее наползать
  function viewSize() {
    const doc = document.documentElement;
    return { w: doc.clientWidth, h: doc.clientHeight };
  }

  function barSize() {
    return {
      w: isMobile() ? viewSize().w - MARGIN * 2 : Math.min(400, viewSize().w - MARGIN * 2),
      h: 72
    };
  }

  function openSize() {
    return {
      w: isMobile() ? viewSize().w : Math.min(460, viewSize().w - 32),
      h: isMobile() ? viewSize().h : Math.min(640, viewSize().h - 32)
    };
  }

  // x и b -- отступы слева и снизу; top всегда сбрасывается
  function place(x, b) {
    shell.style.left = Math.round(x) + "px";
    shell.style.bottom = Math.round(b) + "px";
    shell.style.top = "";
  }

  function clampPos(x, b, w, h) {
    const maxX = Math.max(MARGIN, viewSize().w - w - MARGIN);
    const maxB = Math.max(MARGIN, viewSize().h - h - MARGIN);
    return {
      x: Math.min(Math.max(MARGIN, x), maxX),
      b: Math.min(Math.max(MARGIN, b), maxB)
    };
  }

  // height -- фактическая высота бара: при hover панель подрастает до 130px
  function placeBar(pos, height) {
    const p = clampPos(pos.x, pos.b, barSize().w, height || barSize().h);
    place(p.x, p.b);
    barPos = p;
  }

  function defaultBarPos() {
    return {
      x: viewSize().w - barSize().w - MARGIN,
      b: MARGIN
    };
  }

  // окно раскрывается на сохраненном месте (если окно таскали) или по
  // центру экрана, края поджимаются
  function expandPlace() {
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
    const x = Math.min(Math.max(MARGIN, rect.left + rect.width / 2 - size.w / 2), viewSize().w - size.w - MARGIN);
    place(x, Math.max(MARGIN, (viewSize().h - size.h) / 2));
  }

  // бар встает на сохраненное место (или в правый нижний угол по умолчанию);
  // на мобильных сохраненная на десктопе позиция не применяется
  function placeHome(height) {
    placeBar(isMobile() ? defaultBarPos() : (barPos || defaultBarPos()), height);
  }

  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(POS_KEY));
  } catch {
    saved = null;
  }
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.b) && !isMobile()) placeBar(saved);
  else placeBar(defaultBarPos());

  // окно таскает отдельно от бара и помнит свое место между визитами
  try {
    saved = JSON.parse(localStorage.getItem(WIN_KEY));
  } catch {
    saved = null;
  }
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.b)) winPos = { x: saved.x, b: saved.b };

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
    function onMove(moveEvent) {
      moved = true;
      placeBar({
        x: moveEvent.clientX - dx,
        b: startB - (moveEvent.clientY - startY)
      }, shell.offsetHeight);
    }
    function onUp() {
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
          localStorage.removeItem(WIN_KEY);
        }
        localStorage.setItem(POS_KEY, JSON.stringify(barPos));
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
    function onMove(moveEvent) {
      const size = openSize();
      winPos = clampPos(moveEvent.clientX - dx, startB - (moveEvent.clientY - startY), size.w, size.h);
      place(winPos.x, winPos.b);
      // панель -- один объект: окно перетащили -- бар при сворачивании
      // встанет на то же место, а не уедет обратно
      barPos = clampPos(winPos.x, winPos.b, barSize().w, barSize().h);
    }
    function onUp() {
      windowGrip.removeEventListener("pointermove", onMove);
      windowGrip.removeEventListener("pointerup", onUp);
      windowGrip.removeEventListener("pointercancel", onUp);
      shell.classList.remove("dragging");
      try {
        localStorage.setItem(WIN_KEY, JSON.stringify(winPos));
        localStorage.setItem(POS_KEY, JSON.stringify(barPos));
      } catch {
        /* приватный режим -- переживем */
      }
    }
    windowGrip.addEventListener("pointermove", onMove);
    windowGrip.addEventListener("pointerup", onUp);
    windowGrip.addEventListener("pointercancel", onUp);
  });

  // непрерывный вертикальный свайп мобильной ветки: панель следует за
  // пальцем между геометрией бара и окна (промежуточная поза при
  // удержании); px -- смещение к цели, возвращает прогресс 0..1.
  // Размеры состояний -- те же задубленные, что в placeHome/expandPlace
  function swipeFollow(px, toOpen) {
    if (!isMobile()) return 0;
    const size = viewSize();
    const bar = barSize();
    const travel = Math.max(1, size.h - bar.h);
    const f = Math.max(0, Math.min(1, px / travel));
    const mix = function (a, b) { return Math.round(a + (b - a) * f); };
    const fromLeft = toOpen ? MARGIN : 0;
    const toLeft = toOpen ? 0 : MARGIN;
    const fromBottom = toOpen ? MARGIN : 0;
    const toBottom = toOpen ? 0 : MARGIN;
    const fromWidth = toOpen ? bar.w : size.w;
    const toWidth = toOpen ? size.w : bar.w;
    shell.style.left = mix(fromLeft, toLeft) + "px";
    shell.style.bottom = mix(fromBottom, toBottom) + "px";
    shell.style.width = mix(fromWidth, toWidth) + "px";
    shell.style.height = mix(bar.h, size.h) + "px";
    // бар скруглен на 16px, мобильное окно стоит в ноль
    shell.style.borderRadius = Math.round(16 * (toOpen ? 1 - f : f)) + "px";
    return f;
  }

  // сброс промежуточной геометрии: панель возвращается под управление
  // классов (исходное для жеста состояние); transition в css доводит ее
  // и до цели, если жест довели
  function swipeReset(toOpen) {
    shell.style.width = "";
    shell.style.height = "";
    shell.style.borderRadius = "";
    if (toOpen) placeHome();
    else expandPlace();
  }

  return { placeHome, expandPlace, swipeFollow, swipeReset };
}
