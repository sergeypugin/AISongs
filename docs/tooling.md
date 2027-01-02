# Тулинг: кто что проверяет и где искать ошибки

Как устроены проверки проекта: какой инструмент что ловит, где появляется ошибка и почему зелёная сборка не значит, что типы в порядке. Про раскладку модулей и бандлы -- в [architecture.md](architecture.md), правила запуска проверок -- в [AGENTS.md](../AGENTS.md).

<!-- toc -->
- [Карта инструментов](#карта-инструментов)
- [Что надо знать заранее](#что-надо-знать-заранее)
- [Где появляются ошибки](#где-появляются-ошибки)
- [Потоки dev, build, lint и CI](#потоки-dev-build-lint-и-ci)
<!-- tocstop -->

## Карта инструментов

| Инструмент | Что делает | Какие ошибки ловит | Конфиг |
|---|---|---|---|
| esbuild | компилирует TS в JS и склеивает бандлы | синтаксические ошибки, битые пути импорта | прямо в коде: [build/esbuild.ts](../build/esbuild.ts) |
| tsc --noEmit | проверка типов, файлов не пишет | несовпадение типов, неверные аргументы, опечатки в полях | [tsconfig.json](../tsconfig.json) |
| oxlint | быстрые правила качества кода | подозрительные паттерны, неиспользуемые переменные | [.oxlintrc.json](../.oxlintrc.json) |
| stylelint | проверяет css | цвета мимо tokens.css, запрещённые rgb/hsl | [stylelint.config.mjs](../stylelint.config.mjs) |
| rumdl | проверяет markdown | битые относительные ссылки, рассинхрон toc | [.rumdl.toml](../.rumdl.toml) |
| eleventy | рендерит html и копирует ассеты | битые данные песен: meta.json, sync.json | [eleventy.config.js](../eleventy.config.js) |

Сфера действия типов -- src/ плюс data-файл [site/_data/songs.js](../site/_data/songs.js): `include: ["src", "site/_data/songs.js"]` в [tsconfig.json](../tsconfig.json), для js включён checkJs. songs.js типизирован JSDoc-ом (Eleventy 3 грузит глобальные data-файлы только из json/mjs/cjs/js, .ts не подхватывает); типы Song/SyncLine переиспользуются из src/shared/types.ts. Сборочный конфиг [eleventy.config.js](../eleventy.config.js) -- обычный JS: типы для него не проверяются, oxlint даёт ему node-env. [build/esbuild.ts](../build/esbuild.ts) -- TypeScript: Node 26 исполняет .ts нативно (type stripping), без отдельного конфига

## Что надо знать заранее

- esbuild типы не проверяет: он срезает аннотации и собирает бандл. Ошибка типов (опечатка в поле, неверный аргумент функции) не уронит `npm run build` -- сайт соберётся с багом внутри
- типы проверяет только `tsc --noEmit` из пакета typescript, и живёт он в `npm run lint`
- oxlint тоже не считает типы: это быстрые синтаксические правила, а не анализ типов
- поэтому «зелёный build» означает «код собирается», «зелёный lint» -- «типы и правила в порядке». Перед пушем нужны оба

## Где появляются ошибки

- `npm run lint` -- терминал: tsc печатает файл, строку и текст ошибки; oxlint, stylelint и rumdl -- свои списки. Это единственное место, где видны ошибки типов
- `npm run build` -- терминал: esbuild печатает ошибку компиляции с файлом и строкой; eleventy падает с понятной ошибкой валидации данных песен
- `npm run dev` -- обе ошибки видны в одном терминале: esbuild watch печатает пересборку и ошибки, eleventy -- свои; падение одного процесса concurrently убивает второй
- браузер -- только ошибки рантайма (логика, а не типы): консоль DevTools
- CI -- джоба verify в [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) краснеет на lint или build; до deploy дело не доходит

## Потоки dev, build, lint и CI

```bash
npm run dev     # concurrently -k: node build/esbuild.ts --watch + eleventy --serve
npm run build   # eleventy && node build/esbuild.ts
npm run lint    # oxlint && tsc --noEmit, затем stylelint, затем rumdl
```

```mermaid
flowchart LR
    subgraph LINT["npm run lint"]
        TS["src/**/*.ts"] --> TSC["tsc --noEmit: типы"]
        TS --> OX["oxlint: правила"]
        CSS["site/assets/css"] --> SL["stylelint: цвета из tokens"]
        MD["*.md"] --> RM["rumdl: ссылки и toc"]
    end
    TS --> ES["esbuild: компиляция и склейка"] --> DIST["dist/assets/js"]
    SITE["site/ + songs/"] --> EL["eleventy: html + валидация данных"] --> OUT["dist/"]
```

Один и тот же файл TS проходит две независимые проверки: esbuild собирает его в бандл (синтаксис и импорты), tsc проверяет типы. Проверки не знают друг о друге, поэтому ошибка типов проявляется только в lint.
