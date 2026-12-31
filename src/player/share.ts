// Кнопка «Поделиться» у названия трека: где есть системная шторка --
// отдаем ссылку ей, иначе кладем в буфер обмена и показываем тост

import type { Song } from "../shared/types";

export function createShare(button: HTMLElement | null, deps: {
  getSong: () => Song | null;
  toast: (text: string) => void;
}): void {
  if (!button) return;

  button.addEventListener("click", function () {
    const song = deps.getSong();
    if (!song) return;
    const url = window.location.origin + "/#" + song.id;
    if (navigator.share) {
      // отмена пользователем -- не ошибка, молча закрываем шторку;
      // прочие сбои шторки сообщаем тостом
      navigator.share({ title: song.title, url: url }).catch(function (err) {
        if (err && err.name === "AbortError") return;
        deps.toast("Не удалось поделиться");
      });
      return;
    }
    if (!navigator.clipboard) {
      deps.toast("Не удалось скопировать ссылку");
      return;
    }
    navigator.clipboard.writeText(url).then(function () {
      deps.toast("Ссылка скопирована");
    }, function () {
      deps.toast("Не удалось скопировать ссылку");
    });
  });
}
