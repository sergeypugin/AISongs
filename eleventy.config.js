// https://www.11ty.dev/docs/config/ -- конфиг и опции dir
module.exports = function (eleventyConfig) {
  // страница name.njk собирается как name/index.html -- статический хостинг
  // сам отдаёт index.html для каталога /name/, rewrite-правила не нужны.
  // index.njk остаётся /index.html, error.njk переопределяет permalink сам.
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

  eleventyConfig.addFilter("tojson", (value) => JSON.stringify(value).replace(/</g, "\\u003c"));

  return {
    dir: {
      input: "site",
      includes: "_includes",
      output: "dist"
    }
  };
};
