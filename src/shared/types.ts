// Форматы данных: лёгкий индекс песен приходит из songs-data JSON
// (player.njk), наполняется site/_data/songs.js на сборке; текст и тайминги
// плеер догружает fetch-ом из songs/<id>/sync.json и кладёт в поле sync
export interface SyncLine {
  start: number;
  end: number;
  text: string;
  gap?: boolean;
}

export interface SongIndex {
  id: string;
  title: string;
  who: string;
  order: number;
  fragmentStart: number;
  duration: number;
  cover: string | null;
  audio: string;
}

export interface Song extends SongIndex {
  sync: SyncLine[];
}
