// Кнопка "наверх": класс visible по скроллу, плавный подъём по клику.
import { prefersReducedMotion } from "../shared/motion";

(function () {
  const btn = document.querySelector<HTMLElement>(".back-to-top-btn");
  if (!btn) return;

  const onScroll = () => {
    btn.classList.toggle("visible", window.scrollY > 400);
  };

  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  btn.addEventListener("click", function () {
    const reduced = prefersReducedMotion();
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  });
})();
