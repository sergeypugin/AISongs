// Сборка клиентских бандлов: src -> dist/assets/js (player.js, ui.js).
// TS компилируется и склеивается
import { build, context } from "esbuild";

const watch = process.argv.includes("--watch");

const options = {
  entryPoints: {
    player: "src/player/index.ts",
    ui: "src/ui/index.ts"
  },
  outdir: "dist/assets/js",
  bundle: true,
  format: "esm",
  target: ["es2020"],
  // на прод -- сжатые бандлы без карт, в dev -- читабельный код с картой
  minify: !watch,
  sourcemap: watch ? "inline" : false,
  logLevel: "info"
};

if (watch) {
  const ctx = await context(options);
  await ctx.watch();
  console.log("esbuild: watch запущен");
} else {
  await build(options);
}
