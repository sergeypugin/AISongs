export default {
  extends: ["stylelint-config-standard"],
  ignoreFiles: ["dist/**", "node_modules/**", "_ignore/**"],
  rules: {

    "color-no-hex": true,

    "color-named": "never",

    "function-disallowed-list": ["rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "light-dark"],

    // совместимость со старыми ТВ-браузерами (webOS, старый Chromium):
    // range-синтаксис media-запросов и shorthand inset там не работают
    "media-feature-range-notation": "prefix",
    "declaration-block-no-redundant-longhand-properties": null
  },
  overrides: [
    {
      files: ["site/assets/css/tokens.css"],
      rules: {
        "color-no-hex": null,
        "color-named": null,
        "function-disallowed-list": null,
      },
    },
  ],
};
