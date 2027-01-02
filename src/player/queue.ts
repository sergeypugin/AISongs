// Очередь треков: список каталога с номером, миниатюрой, названием,
// исполнителем и длительностью; текущий трек подсвечен эквалайзером
// в миниатюре. Длительность приходит с сборки в songs-data

import type { Song } from "../shared/types";

export function createQueue(queueEl: HTMLElement, songs: Song[], options: {
  fallbackCover: string;
  formatTime: (value: number) => string;
  onPick: (song: Song) => void;
}): {
  render(currentSrc: string | null, queueSrcs?: string[]): void;
  update(currentSrc: string | null, queueSrcs?: string[]): void;
} {
  let rendered = false;
  const fallbackCover = options.fallbackCover;
  const onPick = options.onPick;
  const formatTime = options.formatTime;
  // состав очереди: по умолчанию весь каталог, после setQueue -- контекст запуска
  let list: Song[] = songs;

  function eqIcon(): HTMLSpanElement {
    const eq = document.createElement("span");
    eq.className = "player-q-eq";
    for (let i = 0; i < 3; i++) eq.appendChild(document.createElement("i"));
    return eq;
  }

  // полная перерисовка: заодно переносит подсветку текущего трека
  function render(currentSrc: string | null, queueSrcs?: string[]): void {
    rendered = true;
    if (queueSrcs) {
      const inQueue = new Set(queueSrcs);
      list = songs.filter(function (song) { return inQueue.has(song.audio); });
    }
    queueEl.textContent = "";
    list.forEach(function (song, index) {
      const li = document.createElement("li");
      li.className = "player-q-item" + (song.audio === currentSrc ? " current" : "");

      const num = document.createElement("span");
      num.className = "player-q-num";
      num.textContent = String(index + 1);

      const thumb = document.createElement("span");
      thumb.className = "player-q-thumb";
      const img = document.createElement("img");
      img.src = song.cover || fallbackCover;
      img.alt = "";
      img.width = 40;
      img.height = 40;
      img.loading = "lazy";
      thumb.appendChild(img);
      if (song.audio === currentSrc) thumb.appendChild(eqIcon());

      const text = document.createElement("span");
      text.className = "player-q-text";
      const name = document.createElement("span");
      name.className = "player-q-name";
      name.textContent = song.title;
      const who = document.createElement("span");
      who.className = "player-q-who";
      who.textContent = song.who;
      text.appendChild(name);
      text.appendChild(who);

      const time = document.createElement("span");
      time.className = "player-q-time";
      time.textContent = song.duration ? formatTime(song.duration) : "";

      li.appendChild(num);
      li.appendChild(thumb);
      li.appendChild(text);
      li.appendChild(time);
      li.addEventListener("click", function () {
        onPick(song);
      });
      queueEl.appendChild(li);
    });
  }

  // точечная подсветка без пересборки списка: скролл и ленивые картинки
  // не сбрасываются при смене трека; эквалайзер переносится в миниатюру
  // нового текущего трека
  function update(currentSrc: string | null, queueSrcs?: string[]): void {
    if (!rendered) return;
    if (queueSrcs) {
      const inQueue = new Set(queueSrcs);
      const next = songs.filter(function (song) { return inQueue.has(song.audio); });
      const changed = next.length !== list.length || next.some(function (song, i) { return song !== list[i]; });
      if (changed) {
        render(currentSrc, queueSrcs);
        return;
      }
    }
    const items = queueEl.children;
    let eq: Element | null = queueEl.querySelector(".player-q-eq");
    list.forEach(function (song, index) {
      const li = items[index];
      if (!li) return;
      const thumb = li.querySelector(".player-q-thumb");
      if (!thumb) return;
      const isCurrent = song.audio === currentSrc;
      li.classList.toggle("current", isCurrent);
      if (isCurrent && eq && eq.parentElement === thumb) return;
      if (isCurrent) {
        if (eq) eq.remove();
        eq = eqIcon();
        thumb.appendChild(eq);
      }
    });
  }

  return {
    render: render,
    update: update
  };
}
