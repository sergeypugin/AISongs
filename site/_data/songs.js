const fs = require("fs");
const path = require("path");

const SONGS_DIR = path.resolve(__dirname, "../../songs");

module.exports = function () {
  const all = fs.readdirSync(SONGS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const dir = path.join(SONGS_DIR, entry.name);
      const metaPath = path.join(dir, "meta.json");
      const audioPath = path.join(dir, "audio.mp3");
      const coverExts = ["webp", "svg", "png"];
      const coverPath = coverExts.map((ext) => path.join(dir, `cover.${ext}`)).find((p) => fs.existsSync(p));
      const syncPath = path.join(dir, "sync.json");
      const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));

      if (meta.id !== entry.name) {
        throw new Error(`Song id mismatch in ${entry.name}/meta.json`);
      }
      for (const field of ["id", "title", "who"]) {
        if (typeof meta[field] !== "string" || !meta[field].trim()) {
          throw new Error(`Missing or empty "${field}" in ${entry.name}/meta.json`);
        }
      }
      const start = Number(meta.fragmentStart);
      if (!Number.isFinite(start) || start < 0) {
        throw new Error(`Bad "fragmentStart" in ${entry.name}/meta.json`);
      }
      if (!fs.existsSync(audioPath)) {
        throw new Error(`Missing audio.mp3 in ${entry.name}/`);
      }

      const startLabel = Math.floor(start / 60) + ":" + String(start % 60).padStart(2, "0");

      // Синхротекст: построчные тайминги с текстом, результат ИИ-транскрибации
      // (см. TRANSCRIBE.md). Обязателен: без него песне нечего показывать
      // в плеере, на examples и в чате. "gap": true -- перед строкой отступ
      // (конец куплета/припева)
      let sync = null;
      if (fs.existsSync(syncPath)) {
        try {
          sync = JSON.parse(fs.readFileSync(syncPath, "utf8"));
        } catch (e) {
          throw new Error(`Bad sync.json in ${entry.name}/: не парсится как JSON (${e.message}) -- если файл пустой, прогони транскрибацию (TRANSCRIBE.md)`);
        }
        const bad = !Array.isArray(sync) || sync.length === 0 || sync.some(
          (line) => typeof line.start !== "number" || typeof line.end !== "number"
            || !(line.end > line.start) || typeof line.text !== "string" || !line.text.trim()
            || (line.gap !== undefined && typeof line.gap !== "boolean")
        );
        if (bad) {
          throw new Error(`Bad sync.json in ${entry.name}/: нужен массив {start, end, text, gap?}`);
        }
        if (sync[0].gap || sync[sync.length - 1].gap) {
          throw new Error(`sync.json in ${entry.name}/: gap у первой или последней строки не имеет смысла`);
        }
        sync.sort((a, b) => a.start - b.start);
      } else {
        throw new Error(`Missing sync.json in ${entry.name}/ -- прогони транскрибацию (TRANSCRIBE.md)`);
      }

      // Текст песни одной строкой с переносами: перед строкой с gap --
      // пустая строка-отступ (используется в чате)
      const lyrics = sync.map((line, i) => (i > 0 && line.gap ? "\n" : "") + line.text).join("\n");

      return {
        ...meta,
        fragmentStart: start,
        startLabel,
        sync,
        lyrics,
        cover: coverPath ? `/songs/${meta.id}/${path.basename(coverPath)}` : null,
        audio: `/songs/${meta.id}/audio.mp3`
      };
    })
    .sort((a, b) => a.order - b.order);

  return {
    all,
    featured: all.filter((song) => song.featured),
    byId: Object.fromEntries(all.map((song) => [song.id, song]))
  };
};
