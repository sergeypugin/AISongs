# Архитектура клиентского кода и сборки

Как устроен фронтенд AISongs: раскладка модулей TypeScript, сборка бандлов esbuild-ом и контракты, которые связывают код с разметкой и css. Технические правила проекта -- в [AGENTS.md](../AGENTS.md), дизайн -- в [DESIGN.md](DESIGN.md).

<!-- toc -->
- [Зачем всё это](#зачем-всё-это)
- [Раскладка модулей](#раскладка-модулей)
  - [src/shared](#srcshared)
  - [src/player](#srcplayer)
- [Сборка и dev-цикл](#сборка-и-dev-цикл)
  - [build/esbuild.ts](#buildesbuildts)
  - [Скрипты package.json](#скрипты-packagejson)
- [Контракты](#контракты)
- [Типы](#типы)
<!-- tocstop -->

## Зачем всё это

Клиентский код живёт в [src/](../src/) мелкими модулями TypeScript: у файла одна ответственность, диффы читаемы, зависимости явные -- это важно и людям, и агентам. Браузеру наоборот: чем меньше файлов, тем лучше, особенно на мобильных. Поэтому esbuild собирает исходники в два бандла, а проверку типов отдельно делает `tsc --noEmit` из lint.

Переезд с десяти отдельных JS-файлов на два бандла уменьшил число запросов страницы с 24 до 17. Замер на проде (декабрь 2026, Playwright resource timing, кэш браузера отключён для неизменённых файлов ревалидацией 304): вес страницы без музыки не изменился -- около 176 КБ на проводе при первом заходе и около 100 КБ на диске, повторный заход -- 5.1 КБ на 304-х, первая краска за 0.31 с. Основной вес страницы -- четыре шрифта woff2 (~97 КБ из 176), поэтому выигрыш от склейки JS -- в числе запросов, а не в байтах: параллельные запросы через H2 и так дёшевы, а на медленных мобильных соединениях каждый лишний round-trip стоит заметнее, чем лишний килобайт минифицированного кода.

Позже полный каталог песен в songs-data сменился лёгким индексом: в каждую страницу вместо ~41 КБ каталога (весь sync и текст) встраивается 1.8 КБ (id, название, исполнитель, порядок, длительность, обложка, audio), а текст с таймингами плеер догружает fetch-ом из `songs/<id>/sync.json` при показе трека.

## Раскладка модулей

```mermaid
flowchart TD
    DATA["songs-data: лёгкий индекс из player.njk"] --> INDEX
    subgraph SRC["src/player -- бандл player.js"]
        INDEX["index.ts -- точка входа, склейка"] --> CORE["core.ts -- аудио, очередь, restore"]
        INDEX --> SHELL["shell.ts -- окно, модалка, жесты"]
        CORE --> LEAF["position, queue, lyrics, cover, colors, share"]
        SHELL --> LEAF
    end
    INDEX --> SHARED["src/shared -- types, constants, dom, storage, format, motion"]
    CORE --> SHARED
    SHELL --> SHARED
    subgraph UI["src/ui -- бандл ui.js"]
        UIINDEX["index.ts"] --> UIMODS["ribbon, text-toggle, top"]
    end
    ESBUILD["build/esbuild.ts"] --> PLAYER["dist/assets/js/player.js"]
    ESBUILD --> UIBUNDLE["dist/assets/js/ui.js"]
    PLAYER -.-> SRC
    UIBUNDLE -.-> UI
```

Точки входа и листовые модули:

### src/shared

- [types.ts](../src/shared/types.ts) -- контракты данных: SongIndex (лёгкий индекс из songs-data), Song с догруженным sync, SyncLine и типы опций модулей. Поля совпадают с тем, что собирает [site/_data/songs.js](../site/_data/songs.js)
- [constants.ts](../src/shared/constants.ts) -- единственный источник констант в JS: размеры панели (бар 400/72, окно 460/640), строка `MOBILE_QUERY`, пороги свайпов, ключи localStorage, имена событий. В css значения уходят переменными -- геометрию выставляет [position.ts](../src/player/position.ts), размер обложки [cover.ts](../src/player/cover.ts); мобильная ветка css включается классом is-mobile от [shell.ts](../src/player/shell.ts)
- [dom.ts](../src/shared/dom.ts) -- `requireEl`/`requireAll`: fail-fast поиск обязательных элементов разметки. Клиентский код договорились делать fail-fast: битая разметка падает громко при инициализации, а не тихо глючит. Опциональные места ищутся обычным querySelector и обрабатывают null
- [storage.ts](../src/shared/storage.ts) -- обёртки localStorage/sessionStorage: в приватном режиме браузер бросает исключение на setItem/getItem, обёртки молча работают без запоминания
- [format.ts](../src/shared/format.ts) -- форматирование времени
- [motion.ts](../src/shared/motion.ts) -- `prefersReducedMotion`

### src/player

Плеер собирается из слоёв через общий контекст:

- [index.ts](../src/player/index.ts) -- точка входа. Гвардит наличие разметки и songs-data, разбирает лёгкий индекс песен, догружает sync.json fetch-ом (кэш промисов, сбой -- тост и ошибка в консоли), собирает DOM-ссылки, создаёт листовые модули и склеивает слои. Здесь же hash-ссылки `/#id` и restore последнего трека
- [core.ts](../src/player/core.ts) -- аудио-движок. Владеет состоянием: текущий src, очередь, repeat/shuffle, restore. Длительности треков приходят с сборки в songs-data, прогресс восстанавливается сразу после перезагрузки. Никакой верстки -- только состояние, события и вызовы контекста
- [shell.ts](../src/player/shell.ts) -- оболочка окна. Раскрытие/сворачивание (морф бара в окно), вкладки, мобильная модальность (player-lock, aria-modal, inert, фокус-ловушка Tab), вертикальные свайпы мобильной ветки, тосты

Листовые модули (position, queue, lyrics, cover, colors, share) получают готовые DOM-элементы и колбеки, контекст плеера им не нужен -- поэтому они независимы и проверяются изолированно.

Контекст (`PlayerContext`) -- общий объект методов: play, stop, advance, expand, showToast и т.д. До сборки слоёв его методы -- заглушки, которые бросают исключение: реальных вызовов до склейки быть не должно, и промах порядка сборки -- громкая ошибка, а не тихий отказ. Порядок сборки: createCore, затем листовые фабрики, затем createShell, затем поздние присвоения showSong/lyricsSeek/lyricsUpdate, и только потом play/restoreLast.

Бандлы независимы: [src/ui/](../src/ui/) не импортирует ничего плеерного и наоборот. Единственная связь -- события документа `song-audio-start`/`song-audio-stop` (лента останавливает автолистание, когда играет песня) и css-контракт `body:has(.player.on) .back-to-top-btn`.

## Сборка и dev-цикл

### build/esbuild.ts

[build/esbuild.ts](../build/esbuild.ts) -- скрипт сборки. Две точки входа (`src/player/index.ts` и `src/ui/index.ts`), bundle: true, format esm, target es2018 (синтаксис новее es2018 опускается до него; полифилы API он не добавляет; заниженный от es2020 target -- для старых ТВ-браузеров, у которых свежий синтаксис вроде ?./?? валит весь бандл на парсинге). На проде бандлы минифицируются без карт кода, в watch-режиме -- читабельный код с inline sourcemap: sourcemap -- это карта соответствия между собранным кодом и исходниками (файл или блок в конце бандла); DevTools по ней показывает в отладчике исходный TS с настоящими номерами строк, а не сжатый JS.

Бандл -- один выходной JS-файл, склеенный из всех модулей, которые импортирует точка входа. esbuild рекурсивно разворачивает импорты на этапе сборки, сортирует модули и вставляет их код в один файл; чтобы у модулей остались приватные переменные, каждый модуль заворачивается в замыкание. Наружу бандл -- обычный ES-модуль, который шаблон подключает тегом `<script type="module">`. В рантайме браузер никаких импортов внутри бандла не разрешает -- это уже готовый линейный код.

Проверку типов esbuild не делает (он только срезает аннотации), поэтому `tsc --noEmit` из пакета typescript живёт в `npm run lint`. Подробно про тулинг и то, где искать ошибки каждого вида -- в [tooling.md](tooling.md).

Eleventy пишет в тот же `dist/` и чужие файлы не трогает -- бандлы esbuild не пропадают при пересборке html.

### Скрипты package.json

```bash
npm run dev      # concurrently: esbuild watch + eleventy --serve; -k убивает второй процесс при падении первого
npm run build    # eleventy, затем esbuild: в чистом чекауте получится полный dist/
npm run lint     # oxlint + tsc --noEmit, stylelint, rumdl
```

Правка TS сама страницу не перезагружает -- обновить вручную; первое открытие сразу после старта dev может не найти бандлы -- тоже обновить.

CI -- [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml), две джобы: verify (lint + build, гоняется и на PR) и deploy (заливка dist в Yandex Object Storage, только push в main и после verify). Новые dev-зависимости esbuild/typescript/concurrently попадают в CI через [package-lock.json](../package-lock.json); linux-бинарь esbuild (`@esbuild/linux-x64`) уже есть в lock-файле.

## Контракты

Связи кода с разметкой и css, которые нельзя ронять молча:

- селекторные: все `data-player-*`, чипы `data-audio`/`data-start`, `data-clamp` -- из [site/_includes/player.njk](../site/_includes/player.njk), [site/index.njk](../site/index.njk), [site/examples.njk](../site/examples.njk), [site/_includes/chat.njk](../site/_includes/chat.njk). Обязательные элементы падают при инициализации (fail-fast), значит переименование класса в разметке заметно сразу
- классы состояний: on/open/dragging/paused/player-lock/show/active -- переключает TS, стилизует css в [site/assets/css/](../site/assets/css/)
- данные: в HTML уходит лёгкий индекс -- `{{ songs.index | tojson | safe }}` в `script#songs-data`; текст и тайминги плеер догружает fetch-ом из `songs/<id>/sync.json` (passthrough в [eleventy.config.js](../eleventy.config.js), загрузчик с кэшем промисов -- в [index.ts](../src/player/index.ts)). Типы SongIndex и Song в [types.ts](../src/shared/types.ts) повторяют вывод [site/_data/songs.js](../site/_data/songs.js). Битые данные роняют сборку, поэтому клиент вправе не защищаться от содержимого sync; сбой загрузки -- тост и ошибка в консоли, тихой порчи текста нет
- события: `song-audio-start`/`song-audio-stop` на document, имена -- в [constants.ts](../src/shared/constants.ts), источник -- [core.ts](../src/player/core.ts), слушатель -- [ribbon.ts](../src/ui/ribbon.ts)
- константы: размеры панели и обложки собраны в [constants.ts](../src/shared/constants.ts); в css они попадают переменными -- геометрию панели выставляет [position.ts](../src/player/position.ts), размер обложки [cover.ts](../src/player/cover.ts), мобильная ветка css включается классом is-mobile, который ставит [shell.ts](../src/player/shell.ts) по строке `MOBILE_QUERY`. Заводить px-дубли констант в css нельзя
- состояния плеера: класс is-mobile на панели переключает мобильную ветку в player.css, player-window.css и player-stage.css -- media query в css не дублируется
- очередь плеера по контексту запуска: на контейнере ставится `data-queue-scope` -- `ribbon` ([site/index.njk](../site/index.njk)), `examples` ([site/examples.njk](../site/examples.njk)), `chat` ([site/_includes/chat.njk](../site/_includes/chat.njk)); при запуске трека [shell.ts](../src/player/shell.ts) передаёт в setQueue видимые чипы/карточки scope в порядке каталога -- очереди «фильтр examples -> категория» и «чат -> одна песня» получаются сами
- фильтр examples прячет чужие карточки только через hidden/display:none и не удаляет их из DOM: состав очереди читается из DOM в момент клика, поэтому спрятанная карточка не должна попадать в выборку (is-connected плюс видимость); фильтры не должны перерисовывать ленту заменой узлов
- инлайн-скрипт в [site/404.njk](../site/404.njk) -- осознанное исключение из правила «клиентский код только в src/»: редирект со страниц ошибок нужен до загрузки бандлов, а 404.html отдаётся хостингом по любому пути

## Типы

- в `src/` разрешён только типобезопасный код: `strict`, `isolatedModules` (ловит паттерны, которые esbuild не умеет, -- const enum и реэкспорт типов без `export type`)
- build-скрипты: [build/esbuild.ts](../build/esbuild.ts) -- TypeScript (Node 26 исполняет .ts нативно); [eleventy.config.js](../eleventy.config.js) -- обычный JS с node-env в oxlint. Каталог песен [site/_data/songs.js](../site/_data/songs.js) типизирован JSDoc-ом и проверяется tsc (Eleventy data-каталог не грузит .ts), для eleventy.config.js полного типоза не заводим
