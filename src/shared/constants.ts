// Единственный источник констант плеера. В css значения попадают через
// переменные: геометрию панели выставляет src/player/position.ts, размер
// обложки -- src/player/cover.ts, мобильную ветку css включает класс
// is-mobile, который ставит src/player/shell.ts по MOBILE_QUERY
export const MOBILE_QUERY =
  "(max-width: 560px), (pointer: coarse) and (max-width: 640px), (pointer: coarse) and (max-height: 560px)";

// размеры панели на десктопе, px: бар и развернутое окно
export const BAR_W = 400;
export const BAR_H = 72;
export const OPEN_W = 460;
export const OPEN_H = 640;
export const PANEL_MARGIN = 28;
export const PANEL_RADIUS = 16;

// вертикальный свайп панели: порог старта, доля для коммита,
// отпускание горизонтальной оси и её доминирование
export const SWIPE_START = 12;
export const SWIPE_COMMIT = 0.3;
export const SWIPE_HORIZONTAL = 24;
export const SWIPE_DOMINANCE = 1.4;
export const CLICK_GUARD_MS = 400;

// горизонтальный свайп обложки (смена трека)
export const COVER_SIZE = 224;
export const COVER_THRESHOLD = 56;
export const COVER_DURATION = 300;
export const COVER_EASING = "cubic-bezier(.2, .7, .25, 1)";

export const FALLBACK_COVER = "/assets/img/default-cover.svg";

// ключи localStorage/sessionStorage
export const STORE = {
  last: "player-last",
  modes: "player-modes",
  open: "player-open",
  pos: "player-pos",
  win: "player-pos-open"
} as const;

// контракт с src/ui/ribbon.ts -- имена событий документа
export const EVENTS = {
  audioStart: "song-audio-start",
  audioStop: "song-audio-stop"
} as const;
