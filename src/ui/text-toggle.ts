// Длинные тексты в чате: свёрнуты до двух строк, разворачиваются по клику.
(function () {
  document.addEventListener("click", function (event) {
    if (!(event.target instanceof Element)) return;
    const el = event.target.closest("[data-clamp]");
    if (!el) return;
    el.classList.toggle("open");
    el.setAttribute("aria-expanded", el.classList.contains("open") ? "true" : "false");
  });

  document.addEventListener("keydown", function (event) {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (!(event.target instanceof Element)) return;
    const el = event.target.closest<HTMLElement>("[data-clamp]");
    if (!el) return;
    event.preventDefault();
    el.click();
  });
})();
