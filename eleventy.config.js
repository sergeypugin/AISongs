// https://www.11ty.dev/docs/config/ -- конфиг и опции dir
module.exports = function (eleventyConfig) {
  // https://www.11ty.dev/docs/permalinks/#remove-trailing-slashes -- URL без расширения
  eleventyConfig.addGlobalData("permalink", () => {
    return (data) =>
      `${data.page.filePathStem}.${data.page.outputFileExtension}`;
  });

  eleventyConfig.addUrlTransform((page) => {
    if (page.url.endsWith(".html")) {
      return page.url.slice(0, -1 * ".html".length);
    }
  });

  return {
    dir: {
      input: "site",
      includes: "_includes",
      output: "dist"
    }
  };
};
