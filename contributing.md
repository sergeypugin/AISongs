# Contributing: как работать с сайтом

Сайт собран на [Eleventy](https://www.11ty.dev/): исходники в [site/](site/), на выходе сборки -- статика в `dist/`, которая заливается в бакет [Yandex Object Storage](https://center.yandex.cloud/). Подробнее о деплое [в этой заметке](https://github.com/sergeypugin/pugin-group/blob/main/deploy.md).

## Структура

- [site/](site/) -- исходники сайта
- [site/_includes/base.njk](site/_includes/base.njk) -- общий каркас страниц
- [site/index.njk](site/index.njk) -- главная страница
- [site/oferta.md](site/oferta.md) -- текст оферты, правится здесь
- [eleventy.config.js](eleventy.config.js) -- настройки сборки
- [DESIGN.md](docs/DESIGN.md) -- дизайн-правила сайта: читать перед любой правкой внешнего вида
- [AGENTS.md](AGENTS.md) -- технические правила проекта: структура, форматы
  данных, ловушки, проверка изменений
- [TRANSCRIBE.md](docs/TRANSCRIBE.md) -- промпт для ИИ-транскрибации песни
  с построчными таймкодами
- `dist/` -- готовый сайт, создаётся сборкой, в git не хранится

> [!important]
> Об URL: Eleventy по умолчанию собирает страницу `name.njk` в `name/index.html`, доступную по `/name/`. У оферты в [site/oferta.md](site/oferta.md) явно задан `permalink: /oferta.html`, поэтому ссылка ведёт на `/oferta.html`. Для нестандартного URL задавайте permalink явно; он нужен, например, странице 404 ([site/404.njk](site/404.njk)).

## Разовая установка

1. Проверьте в терминале:
```bash
node -v
npm -v
```
2. В корне репы выполните:
```bash
npm install
```
Команда прочитает `package.json` и скачает Eleventy в `node_modules` (в git она не попадает -- уже прописана в [.gitignore](.gitignore)). Рядом появится [package-lock.json](package-lock.json) -- в git он должен сохраниться, он фиксирует версии.

## Локальная работа

```bash
npm run dev
```
Запускает dev-сервер с живой перезагрузкой на <http://localhost:8080> -- правите файлы, страница в браузере обновляется сама.

```bash
npm run build
```
Собирает сайт в `dist/` -- удобно глянуть результат перед пушем. Перед PR или пушем запустите `npm run lint` (oxlint, stylelint и rumdl), затем `npm run build`. Сообщения коммитов оформляйте по Conventional Commits; подробности -- в [AGENTS.md](AGENTS.md).

## Документация на сборщик сайта

- [Eleventy: обзор и гайды](https://www.11ty.dev/docs/)
- [Eleventy: конфигурационный файл (там же опции dir)](https://www.11ty.dev/docs/config/)
- [Eleventy: front-matter и permalink](https://www.11ty.dev/docs/data-frontmatter/)
- [Eleventy: permalinks](https://www.11ty.dev/docs/permalinks/)
- [Eleventy: шаблоны Nunjucks](https://www.11ty.dev/docs/languages/nunjucks/)
- [Nunjucks: полный синтаксис](https://mozilla.github.io/nunjucks/)
