// Очередь треков: список каталога с номером, миниатюрой, названием,
// исполнителем и длительностью; текущий трек подсвечен эквалайзером
// в миниатюре. Длительностей в meta.json нет -- добираем по одному
// треку через Audio c preload="metadata" и кэшируем.

import type { Song } from "../shared/types";

export function createQueue(queueEl: HTMLElement, songs: Song[], options: {
  fallbackCover: string;
  formatTime: (value: number) => string;
  onPick: (song: Song) => void;
}): {
  render(currentSrc: string | null): void;
  update(currentSrc: string | null): void;
  probeDurations(): void;
} {
  let rendered = false;
  const durations = new Map<string, number>();
  const fallbackCover = options.fallbackCover;
  const onPick = options.onPick;
  const formatTime = options.formatTime;

  function eqIcon(): HTMLSpanElement {
    const eq = document.createElement("span");
    eq.className = "player-q-eq";
    for (let i = 0; i < 3; i++) eq.appendChild(document.createElement("i"));
    return eq;
  }

  // полная перерисовка: заодно переносит подсветку текущего трека
  function render(currentSrc: string | null): void {
    rendered = true;
    queueEl.textContent = "";
    songs.forEach(function (song, index) {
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
      const duration = durations.get(song.audio);
      time.textContent = duration ? formatTime(duration) : "";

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
  function update(currentSrc: string | null): void {
    if (!rendered) return;
    const items = queueEl.children;
    let eq: Element | null = queueEl.querySelector(".player-q-eq");
    songs.forEach(function (song, index) {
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

  function refreshTimes(): void {
    if (!rendered) return;
    const cells = queueEl.querySelectorAll(".player-q-time");
    songs.forEach(function (song, index) {
      const cell = cells[index];
      const duration = durations.get(song.audio);
      if (cell && duration) cell.textContent = formatTime(duration);
    });
  }

  function probeDurations(): void {
    let index = 0;
    function next(): void {
      if (index >= songs.length) return;
      const song = songs[index++];
      if (durations.has(song.audio)) {
        next();
        return;
      }
      const probe = new Audio();
      probe.preload = "metadata";
      let finished = false;
      let timer = 0;
      const done = function (): void {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (Number.isFinite(probe.duration) && probe.duration > 0) {
          durations.set(song.audio, probe.duration);
        }
        probe.removeAttribute("src");
        probe.load();
        refreshTimes();
        next();
      };
      probe.addEventListener("loadedmetadata", done, { once: true });
      probe.addEventListener("error", done, { once: true });
      // зависший запрос не должен навсегда блокировать цепочку дозагрузки
      timer = setTimeout(done, 5000);
      probe.src = song.audio;
    }
    next();
  }

  return {
    render: render,
    update: update,
    probeDurations: probeDurations
  };
}
