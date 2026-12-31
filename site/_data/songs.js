const fs = require("fs");
const path = require("path");

const SONGS_DIR = path.resolve(__dirname, "../../songs");

// Таблицы MPEG Layer III: индексация битрейта/частоты идет по байтам заголовка
// кадра; version 3 -- MPEG1, 2 -- MPEG2, 0 -- MPEG2.5 (1 -- зарезервирован)
const MP3_BITRATES = {
  3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  0: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
};
const MP3_SAMPLERATES = {
  3: [44100, 48000, 32000],
  2: [22050, 24000, 16000],
  0: [11025, 12000, 8000]
};

// Разбор заголовка кадра с позиции offset; возвращает null для мусора.
// layer хранится инвертированным в заголовке: 01 -- Layer III
function parseFrameHeader(buf, offset) {
  if (buf[offset] !== 0xff || (buf[offset + 1] & 0xe0) !== 0xe0) return null;
  const version = (buf[offset + 1] >> 3) & 3;
  const layer = (buf[offset + 1] >> 1) & 3;
  const bitrateIndex = buf[offset + 2] >> 4;
  const samplerateIndex = (buf[offset + 2] >> 2) & 3;
  if (version === 1 || layer !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || samplerateIndex === 3) return null;
  return {
    version: version,
    bitrate: MP3_BITRATES[version][bitrateIndex] * 1000,
    samplerate: MP3_SAMPLERATES[version][samplerateIndex],
    padding: (buf[offset + 2] >> 1) & 1,
    mode: (buf[offset + 3] >> 6) & 3
  };
}

// Длительность mp3 из заголовков: Xing/Info-тег VBR-кадра дает точное число
// кадров; для CBR без тега -- оценка по размеру файла и битрейту (проверяем,
// что второй кадр с тем же битрейтом). VBR без тега не вычислим -- падение
// сборки с понятной ошибкой. Читаются только первые килобайты файла
function mp3Duration(filePath, label) {
  const fail = (message) => {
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

    const samplesPerFrame = frame.version === 3 ? 1152 : 576;
    const frameSize = Math.floor(samplesPerFrame / 8 * frame.bitrate / frame.samplerate) + frame.padding;

    // Xing/Info лежит после заголовка и side info: stereo 32/17, mono 9/17
    // байт в зависимости от версии; mode 3 -- mono
    const sideInfo = frame.version === 3 ? (frame.mode === 3 ? 17 : 32) : (frame.mode === 3 ? 9 : 17);
    const tagOffset = offset + 4 + sideInfo;
    if (tagOffset + 12 < read) {
      const tag = buf.toString("ascii", tagOffset, tagOffset + 4);
      if (tag === "Xing" || tag === "Info") {
        const flags = buf.readUInt32BE(tagOffset + 4);
        if (flags & 1) {
          const frames = buf.readUInt32BE(tagOffset + 8);
          const duration = frames * samplesPerFrame / frame.samplerate;
          if (!(duration > 0)) fail("Xing tag declares zero frames");
          return Math.round(duration * 10) / 10;
        }
      }
    }

    // CBR: у следующего кадра тот же битрейт -- оцениваем по размеру данных
    const next = parseFrameHeader(buf, offset + frameSize);
    if (next && next.bitrate === frame.bitrate) {
      const dataStart = audioStart + offset;
      const duration = (size - dataStart) * 8 / frame.bitrate;
      if (!(duration > 0)) fail("file too small for the declared bitrate");
      return Math.round(duration * 10) / 10;
    }
    fail("VBR without Xing/Info tag -- перекодируйте файл или добавьте тег");
  } finally {
    fs.closeSync(fd);
  }
}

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
      let meta;
      try {
        meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
      } catch (e) {
        throw new Error(`Bad meta.json in ${entry.name}/: не парсится как JSON (${e.message})`);
      }

      if (meta.id !== entry.name) {
        throw new Error(`Song id mismatch in ${entry.name}/meta.json`);
      }
      for (const field of ["id", "title", "who"]) {
        if (typeof meta[field] !== "string" || !meta[field].trim()) {
          throw new Error(`Missing or empty "${field}" in ${entry.name}/meta.json`);
        }
      }
      if (!Number.isFinite(meta.order)) {
        throw new Error(`Bad "order" in ${entry.name}/meta.json`);
      }
      const start = Number(meta.fragmentStart);
      if (!Number.isFinite(start) || start < 0) {
        throw new Error(`Bad "fragmentStart" in ${entry.name}/meta.json`);
      }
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
      let sync = null;
      if (fs.existsSync(syncPath)) {
        try {
          sync = JSON.parse(fs.readFileSync(syncPath, "utf8"));
        } catch (e) {
          throw new Error(`Bad sync.json in ${entry.name}/: не парсится как JSON (${e.message}) -- если файл пустой, прогони транскрибацию (TRANSCRIBE.md)`);
        }
        const bad = !Array.isArray(sync) || sync.length === 0 || sync.some(
          (line) => typeof line.start !== "number" || line.start < 0
            || typeof line.end !== "number" || !(line.end > line.start)
            || typeof line.text !== "string" || !line.text.trim()
            || (line.gap !== undefined && typeof line.gap !== "boolean")
        );
        if (bad) {
          throw new Error(`Bad sync.json in ${entry.name}/: нужен массив {start, end, text, gap?}`);
        }
        if (sync[0].gap || sync[sync.length - 1].gap) {
          throw new Error(`sync.json in ${entry.name}/: gap у первой или последней строки не имеет смысла`);
        }
        sync.sort((a, b) => a.start - b.start);
        for (let i = 1; i < sync.length; i += 1) {
          if (sync[i - 1].end > sync[i].start) {
            throw new Error(`Overlapping lines in ${entry.name}/sync.json: строки ${i} и ${i + 1} перекрываются`);
          }
        }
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
        duration: mp3Duration(audioPath, entry.name),
        sync,
        lyrics,
        cover: coverPath ? `/songs/${meta.id}/${path.basename(coverPath)}` : null,
        audio: `/songs/${meta.id}/audio.mp3`
      };
    })
    .sort((a, b) => a.order - b.order);

  const byId = Object.fromEntries(all.map((song) => [song.id, song]));
  const dialogPath = path.resolve(__dirname, "dialog.json");
  let dialog;
  try {
    dialog = JSON.parse(fs.readFileSync(dialogPath, "utf8"));
  } catch (e) {
    throw new Error(`Bad dialog.json: не парсится как JSON (${e.message})`);
  }
  for (const [index, item] of (dialog.items || []).entries()) {
    const refs = [item.songRef, item.audio && item.audio.song].filter(Boolean);
    for (const id of refs) {
      if (!byId[id]) {
        throw new Error(`Unknown song id "${id}" in dialog.json, items[${index}]`);
      }
    }
  }

  // Лёгкий индекс для плеера: в HTML уходит только он, полный каталог
  // с sync и lyrics остаётся серверным (chat, examples, лента). Текст
  // и тайминги плеер догружает fetch-ом из songs/<id>/sync.json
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
