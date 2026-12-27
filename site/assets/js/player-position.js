// Позиция плавающей панели: размещение бара и окна, перетаскивание за
// грип, сохранение позиции в localStorage. Размеры состояний держатся
// синхронно с player.css (бар 400px/72px, окно 460px/640px).
// Панель всегда стоит на якоре по нижнему краю (inline left/bottom):
// при наведении она подрастает вверх, а ряд музыки не уезжает вниз.

const POS_KEY = "player-pos";
const MARGIN = 16;

export function createPosition(shell, grip) {
  let barPos = null;

  function isMobile() {
    return window.innerWidth <= 560;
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

  // окно раскрывается по центру экрана, края поджимаются
  function expandPlace() {
    const size = openSize();
    if (isMobile()) {
      place(0, 0);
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
  } catch (err) {
    saved = null;
  }
  if (saved && Number.isFinite(saved.b) && !isMobile()) placeBar(saved);
  else placeBar(defaultBarPos());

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
    const startB = window.innerHeight - rect.bottom;
    const startY = event.clientY;
    grip.setPointerCapture(event.pointerId);
    shell.classList.add("dragging");
    function onMove(moveEvent) {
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
      try {
        localStorage.setItem(POS_KEY, JSON.stringify(barPos));
      } catch (err) {
        /* приватный режим -- переживем */
      }
    }
    grip.addEventListener("pointermove", onMove);
    grip.addEventListener("pointerup", onUp);
    grip.addEventListener("pointercancel", onUp);
  });

  return { placeHome, expandPlace };
}
