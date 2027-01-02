// @ts-check
// Каталог песен для Eleventy. Расширение .js осознанно: глобальные data-файлы
// Eleventy 3 грузит только из json/mjs/cjs/js, .ts не подхватывает. Типизация
// -- JSDoc, общие типы Song/SyncLine из src/shared/types.ts. Проверяется
// tsc --noEmit вместе с src (allowJs/checkJs в tsconfig.json)

/// <reference types="node" />
const fs = require("fs");
const path = require("path");

/**
 * @typedef {import("../../src/shared/types").SyncLine} SyncLine
 * @typedef {import("../../src/shared/types").Song} Song
 * @typedef {import("../../src/shared/types").SongIndex} SongIndex
 * @typedef {Song & { startLabel: string, lyrics: string }} SongFull
 */

const SONGS_DIR = path.resolve(__dirname, "../../songs");

// Таблицы MPEG Layer III: индексация битрейта/частоты идет по байтам заголовка
// кадра; version 3 -- MPEG1, 2 -- MPEG2, 0 -- MPEG2.5 (1 -- зарезервирован)
/** @type {{ [version: number]: number[] }} */
const MP3_BITRATES = {
  3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  0: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
};
/** @type {{ [version: number]: number[] }} */
const MP3_SAMPLERATES = {
  3: [44100, 48000, 32000],
  2: [22050, 24000, 16000],
  0: [11025, 12000, 8000]
};

/** @typedef {{ version: number, bitrate: number, samplerate: number, padding: number, mode: number }} FrameHeader */

// Разбор заголовка кадра с позиции offset; возвращает null для мусора.
// layer хранится инвертированным в заголовке: 01 -- Layer III
/** @param {Buffer} buf @param {number} offset @returns {FrameHeader | null} */
function parseFrameHeader(buf, offset) {
  if (buf[offset] !== 0xff || (buf[offset + 1] & 0xe0) !== 0xe0) return null;
  const version = (buf[offset + 1] >> 3) & 3;
  const layer = (buf[offset + 1] >> 1) & 3;
  const bitrateIndex = buf[offset + 2] >> 4;
  const samplerateIndex = (buf[offset + 2] >> 2) & 3;
  if (version === 1 || layer !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || samplerateIndex === 3) return null;
  const bitrates = MP3_BITRATES[version];
  const samplerates = MP3_SAMPLERATES[version];
  return {
    version: version,
    bitrate: bitrates[bitrateIndex] * 1000,
    samplerate: samplerates[samplerateIndex],
    padding: (buf[offset + 2] >> 1) & 1,
    mode: (buf[offset + 3] >> 6) & 3
  };
}

// Длительность mp3 из заголовков: Xing/Info-тег VBR-кадра дает точное число
// кадров; для CBR без тега -- оценка по размеру файла и битрейту (проверяем,
// что второй кадр с тем же битрейтом). VBR без тега не вычислим -- падение
// сборки с понятной ошибкой. Читаются только первые килобайты файла
/** @param {string} filePath @param {string} label @returns {number} */
function mp3Duration(filePath, label) {
  const fail = (/** @type {string} */ message) => {
    throw new Error(`Cannot compute duration of audio.mp3 in ${label}/: ${message}`);
  };
  const size = fs.statSync(filePath).size;
  const fd = fs.openSync(filePath, "r");
  try {
    const head = Buffer.alloc(10);
    fs.readSync(fd, head, 0, 10, 0);
    let audioStart = 0;
    if (head.toString("ascii", 0, 3) === "ID3") {
      // размер тега -- synchsafe-целое из младших 7 бит четырех байтов
      audioStart = 10 + ((head[6] & 0x7f) << 21 | (head[7] & 0x7f) << 14 | (head[8] & 0x7f) << 7 | (head[9] & 0x7f));
    }
    const buf = Buffer.alloc(8192);
    const read = fs.readSync(fd, buf, 0, 8192, audioStart);

    let offset = -1;
    /** @type {FrameHeader | null} */
    let frame = null;
    for (let i = 0; i < read - 4; i += 1) {
      const parsed = parseFrameHeader(buf, i);
      if (parsed) {
        offset = i;
        frame = parsed;
        break;
      }
    }
    if (!frame) fail("frame header not found in the first KB after the ID3 tag");
    const fr = /** @type {FrameHeader} */ (frame);

    const samplesPerFrame = fr.version === 3 ? 1152 : 576;
    const frameSize = Math.floor(samplesPerFrame / 8 * fr.bitrate / fr.samplerate) + fr.padding;

    // Xing/Info лежит после заголовка и side info: stereo 32/17, mono 9/17
    // байт в зависимости от версии; mode 3 -- mono
    const sideInfo = fr.version === 3 ? (fr.mode === 3 ? 17 : 32) : (fr.mode === 3 ? 9 : 17);
    const tagOffset = offset + 4 + sideInfo;
    if (tagOffset + 12 < read) {
      const tag = buf.toString("ascii", tagOffset, tagOffset + 4);
      if (tag === "Xing" || tag === "Info") {
        const flags = buf.readUInt32BE(tagOffset + 4);
        if (flags & 1) {
          const frames = buf.readUInt32BE(tagOffset + 8);
          const duration = frames * samplesPerFrame / fr.samplerate;
          if (!(duration > 0)) fail("Xing tag declares zero frames");
          return Math.round(duration * 10) / 10;
        }
      }
    }

    // CBR: у следующего кадра тот же битрейт -- оцениваем по размеру данных
    const next = parseFrameHeader(buf, offset + frameSize);
    if (next && next.bitrate === fr.bitrate) {
      const dataStart = audioStart + offset;
      const duration = (size - dataStart) * 8 / fr.bitrate;
      if (!(duration > 0)) fail("file too small for the declared bitrate");
      return Math.round(duration * 10) / 10;
    }
    throw new Error(`Cannot compute duration of audio.mp3 in ${label}/: VBR without Xing/Info tag -- перекодируйте файл или добавьте тег`);
  } finally {
    fs.closeSync(fd);
  }
}

/** @param {{ id?: unknown, title?: unknown, who?: unknown, order?: unknown, fragmentStart?: unknown }} meta @param {string} dirName @returns {number} */
function validateMeta(meta, dirName) {
  if (meta.id !== dirName) {
    throw new Error(`Song id mismatch in ${dirName}/meta.json`);
  }
  const strings = /** @type {{ id: string, title: string, who: string }} */ (meta);
  const fields = /** @type {Array<"id" | "title" | "who">} */ (["id", "title", "who"]);
  for (const field of fields) {
    if (typeof strings[field] !== "string" || !strings[field].trim()) {
      throw new Error(`Missing or empty "${field}" in ${dirName}/meta.json`);
    }
  }
  if (!Number.isFinite(meta.order)) {
    throw new Error(`Bad "order" in ${dirName}/meta.json`);
  }
  const start = Number(meta.fragmentStart);
  if (!Number.isFinite(start) || start < 0) {
    throw new Error(`Bad "fragmentStart" in ${dirName}/meta.json`);
  }
  return start;
}

/** @param {unknown} sync @param {string} dirName @returns {SyncLine[]} */
function validateSync(sync, dirName) {
  const bad = !Array.isArray(sync) || sync.length === 0 || sync.some(
    (line) => typeof line.start !== "number" || line.start < 0
      || typeof line.end !== "number" || !(line.end > line.start)
      || typeof line.text !== "string" || !line.text.trim()
      || (line.gap !== undefined && typeof line.gap !== "boolean")
  );
  if (bad) {
    throw new Error(`Bad sync.json in ${dirName}/: нужен массив {start, end, text, gap?}`);
  }
  const lines = /** @type {SyncLine[]} */ (sync);
  if (lines[0].gap || lines[lines.length - 1].gap) {
    throw new Error(`sync.json in ${dirName}/: gap у первой или последней строки не имеет смысла`);
  }
  lines.sort((a, b) => a.start - b.start);
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i - 1].end > lines[i].start) {
      throw new Error(`Overlapping lines in ${dirName}/sync.json: строки ${i} и ${i + 1} перекрываются`);
    }
  }
  return lines;
}

module.exports = function () {
  /** @type {SongFull[]} */
  const all = fs.readdirSync(SONGS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const dir = path.join(SONGS_DIR, entry.name);
      const metaPath = path.join(dir, "meta.json");
      const audioPath = path.join(dir, "audio.mp3");
      const coverExts = ["webp", "svg", "png"];
      const coverPath = coverExts.map((ext) => path.join(dir, `cover.${ext}`)).find((p) => fs.existsSync(p));
      const syncPath = path.join(dir, "sync.json");
      /** @type {{ id: string, title: string, who: string, order: number, fragmentStart: number }} */
      let meta;
      try {
        meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
      } catch (e) {
        throw new Error(`Bad meta.json in ${entry.name}/: не парсится как JSON (${/** @type {Error} */ (e).message})`);
      }

      const start = validateMeta(meta, entry.name);
      if (!fs.existsSync(audioPath)) {
        throw new Error(`Missing audio.mp3 in ${entry.name}/`);
      }

      // округление до целой секунды: остаток от деления дробных секунд
      // даёт хвост вида 18.599999 из-за плавающей точки
      const totalSeconds = Math.round(start);
      const startLabel = Math.floor(totalSeconds / 60) + ":" + String(totalSeconds % 60).padStart(2, "0");

      // Синхротекст: построчные тайминги с текстом, результат ИИ-транскрибации
      // (см. TRANSCRIBE.md). Обязателен: без него песне нечего показывать
      // в плеере, на examples и в чате. "gap": true -- перед строкой отступ
      // (конец куплета/припева)
      if (!fs.existsSync(syncPath)) {
        throw new Error(`Missing sync.json in ${entry.name}/ -- прогони транскрибацию (TRANSCRIBE.md)`);
      }
      let sync;
      try {
        sync = JSON.parse(fs.readFileSync(syncPath, "utf8"));
      } catch (e) {
        throw new Error(`Bad sync.json in ${entry.name}/: не парсится как JSON (${/** @type {Error} */ (e).message}) -- если файл пустой, прогони транскрибацию (TRANSCRIBE.md)`);
      }
      const lines = validateSync(sync, entry.name);

      // Текст песни одной строкой с переносами: перед строкой с gap --
      // пустая строка-отступ (используется в чате)
      const lyrics = lines.map((line, i) => (i > 0 && line.gap ? "\n" : "") + line.text).join("\n");

      return {
        ...meta,
        fragmentStart: start,
        startLabel,
        duration: mp3Duration(audioPath, entry.name),
        sync: lines,
        lyrics,
        cover: coverPath ? `/songs/${meta.id}/${path.basename(coverPath)}` : null,
        audio: `/songs/${meta.id}/audio.mp3`
      };
    })
    .sort((a, b) => a.order - b.order);

  const byId = Object.fromEntries(all.map((song) => [song.id, song]));
  const dialogPath = path.resolve(__dirname, "dialog.json");
  /** @type {{ items?: Array<{ songRef?: string, audio?: { song?: string } }> }} */
  let dialog;
  try {
    dialog = JSON.parse(fs.readFileSync(dialogPath, "utf8"));
  } catch (e) {
    throw new Error(`Bad dialog.json: не парсится как JSON (${/** @type {Error} */ (e).message})`);
  }
  for (const [index, item] of (dialog.items || []).entries()) {
    const refs = [item.songRef, item.audio && item.audio.song].filter(Boolean);
    for (const id of refs) {
      if (!byId[String(id)]) {
        throw new Error(`Unknown song id "${id}" in dialog.json, items[${index}]`);
      }
    }
  }

  // Лёгкий индекс для плеера: в HTML уходит только он, полный каталог
  // с sync и lyrics остаётся серверным (chat, examples, лента). Текст
  // и тайминги плеер догружает fetch-ом из songs/<id>/sync.json
  /** @type {SongIndex[]} */
  const index = all.map((song) => ({
    id: song.id,
    title: song.title,
    who: song.who,
    order: song.order,
    fragmentStart: song.fragmentStart,
    duration: song.duration,
    cover: song.cover,
    audio: song.audio
  }));

  return { all, byId, index };
};
