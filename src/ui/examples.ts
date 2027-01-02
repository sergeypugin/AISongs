// Examples: чипы категорий фильтруют карточки по data-occasion; кнопка
// «Скопировать» кладёт текст песни в буфер; взаимное закрытие details
// (name="lyrics") уменьшает документ и прыгает скролл -- компенсируем.
(function () {
  const filters = document.querySelector("[data-examples-filters]");
  const list = document.querySelector("[data-examples-list]");
  if (!filters || !list) return;

  const chips = Array.from(filters.querySelectorAll<HTMLButtonElement>(".filter-chip"));
  const cards = Array.from(list.querySelectorAll<HTMLElement>(".example-card"));

  chips.forEach(function (chip) {
    chip.addEventListener("click", function () {
      const occasion = chip.dataset.occasion || "";
      chips.forEach(function (other) {
        const active = other === chip;
        other.classList.toggle("is-active", active);
        other.setAttribute("aria-pressed", active ? "true" : "false");
      });
      cards.forEach(function (card) {
        card.hidden = occasion !== "" && card.dataset.occasion !== occasion;
      });
    });
  });

  const clipboard = navigator.clipboard;
  list.querySelectorAll<HTMLElement>("[data-copy-lyrics]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      const card = btn.closest(".example-card");
      const lyrics = card ? card.querySelector<HTMLElement>(".lyrics") : null;
      if (!lyrics) return;
      const text = lyrics.textContent ?? "";
      // clipboard API требует защищённый контекст и жест: на старых браузерах
      // и при отказе разрешения -- временная textarea c execCommand
      const legacy = function () {
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        try {
          document.execCommand("copy");
        } finally {
          area.remove();
        }
      };
      const done = function () {
        btn.classList.add("copied");
        setTimeout(function () {
          btn.classList.remove("copied");
        }, 1600);
      };
      if (clipboard) {
        clipboard.writeText(text).then(done, function () {
          legacy();
          done();
        });
      } else {
        legacy();
        done();
      }
    });
  });

  // закрытый details выше открытого съедает свою высоту -- возвращаем её
  // скроллом, иначе страница прыгает вверх и начало нового текста теряется.
  // beforetoggle при закрытии по name-группе не приходит, а toggle закрывающегося
  // -- последним (высоту уже не снять): запоминаем высоты открытых заранее,
  // на capture-клике по summary, до того как панель закроется
  const heights = new Map();
  list.querySelectorAll<HTMLDetailsElement>("details.lyrics-details").forEach(function (details) {
    details.addEventListener("click", function () {
      list.querySelectorAll<HTMLDetailsElement>("details.lyrics-details[open]").forEach(function (open) {
        heights.set(open, open.offsetHeight);
      });
    }, true);
    details.addEventListener("toggle", function () {
      if (details.open) return;
      const opened = list.querySelector<HTMLDetailsElement>("details.lyrics-details[open]");
      const closedHeight = heights.get(details) || 0;
      heights.clear();
      if (!opened || !closedHeight) return;
      const closedFirst = Boolean(details.compareDocumentPosition(opened) & Node.DOCUMENT_POSITION_FOLLOWING);
      if (closedFirst) {
        // закрытый был выше: контент открытого уехал вверх экрана -- возвращаем скроллом вверх
        window.scrollBy({ top: -closedHeight, behavior: "auto" });
      }
    });
  });
})();
