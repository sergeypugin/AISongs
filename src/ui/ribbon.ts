// Лента демо: показ по страницам без частичных карточек -- трек сдвигается
// transform-ом (overflow hidden на .ribbon), промежуточных позиций нет.
// Автопрокрутки нет: во время анимации в кадре мелькала обрезанная соседняя
// карточка. Управление -- стрелки, точки, свайп и колесо; клик по карточке
// запускает фрагмент.
(function () {
  const ribbon = document.querySelector<HTMLElement>("[data-ribbon]");
  if (!ribbon) return;

  const track = ribbon.querySelector<HTMLElement>(".ribbon-track");
  if (!track) return;
  const cards = Array.from(track.children) as HTMLElement[];
  const dots = Array.from(ribbon.querySelectorAll<HTMLElement>(".ribbon-dot"));
  const prev = ribbon.querySelector<HTMLButtonElement>("[data-prev]");
  const next = ribbon.querySelector<HTMLButtonElement>("[data-next]");

  // брейкпоинт 720 и зазор 12 живут и в cards.css (.ribbon-track, media 720),
  // менять синхронно с ними
  const perView = () => window.matchMedia("(max-width: 720px)").matches ? 1 : 3;
  const pages = () => Math.max(1, cards.length - perView() + 1);

  // шаг = ширина карточки + зазор 12px из cards.css (.ribbon-track), менять синхронно
  const stepWidth = () => cards[0].getBoundingClientRect().width + 12;

  let index = 0;
  let dragged = false;

  const render = () => {
    if (!cards.length) return;
    index = Math.max(0, Math.min(pages() - 1, index));
    track.style.transform = "translateX(" + (-index * stepWidth()) + "px)";

    dots.forEach(function (dot, dotIndex) {
      dot.classList.toggle("active", dotIndex === index);
      dot.hidden = dotIndex >= pages();
      dot.setAttribute("aria-current", dotIndex === index ? "true" : "false");
    });

    if (prev) prev.disabled = index === 0;
    if (next) next.disabled = index >= pages() - 1;
  };

  const go = (delta: number) => {
    index = Math.max(0, Math.min(pages() - 1, index + delta));
    render();
  };

  // свайп: позиция следует за пальцем, коммитится только на границу
  // страницы -- частичных показов нет. Захват указателя обязателен:
  // без него отпускание мыши вне трека оставляет жест в dragging.
  // Capture берем на event.target, не на track: перенацеливание на track
  // сломало бы клики по карточкам и кнопке play
  let pointerId = 0;
  let startX = 0;
  let startT = 0;
  let base = 0;
  let dragging = false;

  const endDrag = (event: PointerEvent, cancelled: boolean) => {
    if (!dragging || event.pointerId !== pointerId) return;
    dragging = false;
    track.classList.remove("dragging");
    track.removeEventListener("pointermove", onMove);
    track.removeEventListener("pointerup", onUp);
    track.removeEventListener("pointercancel", onCancel);
    // click после drag придёт синхронно следом; если его не будет (отпускание
    // вне карточки), флаг гасим таймером -- иначе следующий честный клик проглотится
    setTimeout(function () {
      dragged = false;
    }, 0);
    // отмененный жест (браузер забрал вертикальный скролл) -- без коммита:
    // его координаты не отражают намерение листать
    if (cancelled) {
      render();
      return;
    }
    const dx = event.clientX - startX;
    const elapsed = performance.now() - startT;
    const width = stepWidth();
    // доведённый жест: больше половины шага или быстрый флик
    if (dx < -width / 2 || (dx < -20 && elapsed < 220)) go(1);
    else if (dx > width / 2 || (dx > 20 && elapsed < 220)) go(-1);
    else render();
  };

  const onMove = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    const dx = event.clientX - startX;
    if (Math.abs(dx) > 8) dragged = true;
    const min = -(pages() - 1) * stepWidth();
    const max = 0;
    const raw = base + dx;
    // резинка у краёв
    const clamped = raw < min ? min + (raw - min) * 0.3 : raw > max ? (raw - max) * 0.3 + max : raw;
    track.style.transform = "translateX(" + clamped + "px)";
  };

  const onUp = (event: PointerEvent) => endDrag(event, false);
  const onCancel = (event: PointerEvent) => endDrag(event, true);

  track.addEventListener("pointerdown", function (event) {
    if (dragging || !event.isPrimary) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    pointerId = event.pointerId;
    startX = event.clientX;
    startT = performance.now();
    base = -index * stepWidth();
    dragged = false;
    dragging = true;
    track.classList.add("dragging");
    track.addEventListener("pointermove", onMove);
    track.addEventListener("pointerup", onUp);
    track.addEventListener("pointercancel", onCancel);
    // захват доставит отпускание вне трека; try/catch -- синтетические
    // события без активного указателя бросают NotFoundError
    try {
      track.setPointerCapture(event.pointerId);
    } catch {
      /* нет активного указателя -- жест всё равно завершится на track */
    }
  });

  // горизонтальное колесо листает постранично; дроссель -- инерционный
  // трекпад шлёт десятки событий на один жест
  let wheelLock = 0;
  track.addEventListener("wheel", function (event) {
    if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    event.preventDefault();
    const now = performance.now();
    if (now - wheelLock < 250) return;
    wheelLock = now;
    go(event.deltaX > 0 ? 1 : -1);
  }, { passive: false });

  // фокус на карточке вне текущей страницы: браузер скроллит overflow-контейнер
  // мимо transform-сетки (частичные карточки на ТВ-пультах) -- возвращаем страницу
  track.addEventListener("focusin", function (event) {
    if (!(event.target instanceof Element)) return;
    const card = event.target.closest(".card");
    const cardIndex = cards.indexOf(card as HTMLElement);
    if (cardIndex === -1) return;
    if (cardIndex < index || cardIndex > index + perView() - 1) {
      index = Math.max(0, Math.min(pages() - 1, cardIndex));
    }
    ribbon.scrollLeft = 0;
    render();
  });

  cards.forEach(function (card) {
    card.addEventListener("click", function (event) {
      // после реального перетаскивания клик не должен запускать песню
      if (dragged) {
        dragged = false;
        return;
      }
      if (!(event.target instanceof Element) || event.target.closest("button, a")) return;
      card.querySelector<HTMLButtonElement>(".play")?.click();
    });
  });

  if (prev) prev.addEventListener("click", function () {
    go(-1);
  });

  if (next) next.addEventListener("click", function () {
    go(1);
  });

  dots.forEach(function (dot, dotIndex) {
    dot.addEventListener("click", function () {
      index = dotIndex;
      render();
    });
  });

  window.addEventListener("resize", render);
  render();
})();
