// https://www.11ty.dev/docs/config/ -- конфиг и опции dir
const fs = require("fs");
const path = require("path");

// иконки: источник -- site/_includes/icons/<name>.svg (полный <svg> без
// width/height), шорткод вклеивает файл в разметку, подставляя размер;
// вывод инлайновый -- CSS красит иконки токенами как раньше
const ICONS_DIR = path.join(__dirname, "site", "_includes", "icons");
const iconCache = new Map();

function icon(name, width, height) {
  width = width || 18;
  let svg = iconCache.get(name);
  if (!svg) {
    try {
      svg = fs.readFileSync(path.join(ICONS_DIR, name + ".svg"), "utf8").trim();
    } catch {
      throw new Error("icon: нет файла site/_includes/icons/" + name + ".svg");
    }
    if (!/^<svg\b/.test(svg)) {
      throw new Error("icon: " + name + ".svg должен начинаться с <svg>");
    }
    iconCache.set(name, svg);
  }
  const h = height || width;
  return svg.replace(/^<svg\b/, `<svg width="${width}" height="${h}"`);
}

module.exports = function (eleventyConfig) {
  // страница name.njk собирается как name/index.html -- статический хостинг
  // сам отдаёт index.html для каталога /name/, rewrite-правила не нужны.
  // index.njk остаётся /index.html, 404.njk переопределяет permalink сам.
  eleventyConfig.addGlobalData("permalink", () => {
    return (data) => {
      const stem = data.page.filePathStem;
      if (data.page.outputFileExtension !== "html" || stem.endsWith("/index")) {
        return `${stem}.${data.page.outputFileExtension}`;
      }
      return `${stem}/index.html`;
    };
  });

  eleventyConfig.addPassthroughCopy({ "site/assets": "assets" });
  eleventyConfig.addPassthroughCopy({ "site/robots.txt": "robots.txt" });
  eleventyConfig.addPassthroughCopy("songs/**/*.mp3");
  eleventyConfig.addPassthroughCopy("songs/**/*.png");
  eleventyConfig.addPassthroughCopy("songs/**/*.webp");
  eleventyConfig.addPassthroughCopy("songs/**/*.svg");
  // sync.json нужен не только сборке: плеер догружает текст fetch-ом
  eleventyConfig.addPassthroughCopy("songs/**/sync.json");

  eleventyConfig.addFilter("tojson", (value) => JSON.stringify(value).replace(/</g, "\\u003c"));

  // уникальные значения поля в порядке следования: чипы категорий на examples
  eleventyConfig.addFilter("uniqBy", (items, key) => {
    const seen = new Set();
    return items.filter((item) => {
      if (seen.has(item[key])) return false;
      seen.add(item[key]);
      return true;
    });
  });


  eleventyConfig.addShortcode("icon", icon);

  // правка svg не триггерит ребилд сама -- каталог под наблюдением,
  // кэш сбрасываем перед каждой пересборкой в watch/serve
  eleventyConfig.addWatchTarget("site/_includes/icons/");
  eleventyConfig.on("eleventy.beforeWatch", function () {
    iconCache.clear();
  });

  return {
    dir: {
      input: "site",
      includes: "_includes",
      output: "dist"
    }
  };
};
