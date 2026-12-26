// Кнопка "наверх": класс visible по скроллу, плавный подъём по клику.
(function () {
  const btn = document.querySelector(".back-to-top-btn");
  if (!btn) return;

  function onScroll() {
    btn.classList.toggle("visible", window.scrollY > 400);
  }

  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  btn.addEventListener("click", function () {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  });
})();
