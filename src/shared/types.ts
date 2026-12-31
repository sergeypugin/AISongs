// Формат данных песен: приходит из songs-data JSON (player.njk),
// наполняется site/_data/songs.js на сборке
export interface SyncLine {
  start: number;
  end: number;
  text: string;
  gap?: boolean;
}

export interface Song {
  id: string;
  title: string;
  who: string;
  order: number;
  fragmentStart: number;
  startLabel: string;
  duration: number;
  sync: SyncLine[];
  lyrics: string;
  cover: string | null;
  audio: string;
}
