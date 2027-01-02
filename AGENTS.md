# AGENTS.md -- правила работы с проектом AISongs

Для агентов и новых разработчиков: как устроен проект, что и как менять, как проверять. Дизайн-правила отдельно -- в [docs/DESIGN.md](docs/DESIGN.md), читать перед любой правкой внешнего вида. Архитектура клиентского кода и сборки -- в [docs/architecture.md](docs/architecture.md).

<!-- toc -->

- [Стек и структура](#стек-и-структура)
  - [Шаблоны](#шаблоны)
  - [Стили](#стили)
  - [Клиентский код](#клиентский-код)
  - [Данные песен](#данные-песен)
- [Форматы данных](#форматы-данных)
- [Ловушки (проверено на ошибках)](#ловушки-проверено-на-ошибках)
  - [Шаблоны и данные](#шаблоны-и-данные)
  - [Плеер](#плеер)
  - [Клиентский код](#клиентский-код-1)
  - [Разметка и css](#разметка-и-css)
  - [Разработка](#разработка)
- [Проверка изменений](#проверка-изменений)
- [Локальный сервер](#локальный-сервер)
- [Прочее](#прочее)

<!-- tocstop -->

## Стек и структура

- Eleventy 3.2.0, Node 26
- шаблоны и данные -- в [site/](site/), клиентский код -- в [src/](src/), сборка -- `npm run build` (Eleventy + esbuild), вывод в `dist/` (в git не хранится)
- деплой -- GitHub Actions в Yandex Object Storage на pesnya-ot-dushi.ru
- устройства клиентского кода и сборки -- [docs/architecture.md](docs/architecture.md)

### Шаблоны

- страницы: [site/index.njk](site/index.njk), [site/examples.njk](site/examples.njk), [site/oferta.md](site/oferta.md), [site/404.njk](site/404.njk) (кастомная 404: /404.html -- её подхватывают и хостинги, и `npx serve` локально)
- общий каркас -- [site/_includes/base.njk](site/_includes/base.njk) (head, header, footer), чат главной -- [site/_includes/chat.njk](site/_includes/chat.njk)
- плеер (плавающая панель, songs-data) -- целиком в [site/_includes/player.njk](site/_includes/player.njk), подключается одной строкой из base.njk
- общие иконки -- svg-файлы в [site/_includes/icons/](site/_includes/icons/), вывод шорткодом `{% icon "play", 18 %}` из [eleventy.config.js](eleventy.config.js)

### Стили

- каталог [site/assets/css/](site/assets/css/): [tokens.css](site/assets/css/tokens.css) -- единственный источник цветов; [base.css](site/assets/css/base.css) -- каркас; блоки -- [hero.css](site/assets/css/hero.css) (шапки и 404), [buttons.css](site/assets/css/buttons.css), [cards.css](site/assets/css/cards.css) (карточка, лента, play), [order.css](site/assets/css/order.css) (шаги заказа), [examples.css](site/assets/css/examples.css), [prose.css](site/assets/css/prose.css) (оферта); [chat.css](site/assets/css/chat.css) -- чат; плеер -- четырьмя слоями: [player.css](site/assets/css/player.css) (каркас панели, морф, тост), [player-bar.css](site/assets/css/player-bar.css) (бар), [player-window.css](site/assets/css/player-window.css) (каркас окна, контроли), [player-stage.css](site/assets/css/player-stage.css) (обложка, текст, очередь); [fonts.css](site/assets/css/fonts.css)
- в вёрстке цветов хардкодить нельзя, только `var(--...)` из tokens.css -- правило гоняет stylelint: color-no-hex плюс запрет rgb/hsl вне tokens.css, производные оттенки -- через color-mix от токенов
- тени и полупрозрачные подложки -- тоже токены: `--shadow-*`, `--bg-glass`, `--sheen`, `--eq-backdrop`, `--mask-solid`

### Клиентский код

- [src/shared/](src/shared/) -- типы, константы и общие утилиты
- [src/player/](src/player/) -- точка входа [index.ts](src/player/index.ts), ядро аудио [core.ts](src/player/core.ts), оболочка окна [shell.ts](src/player/shell.ts) и листовые модули: позиция, очередь, текст, обложка, цвета, share
- [src/ui/](src/ui/) -- лента, фильтры и копирование текста на examples, сворачивание текста и кнопка «наверх»
- [build/esbuild.ts](build/esbuild.ts) собирает два бандла, `dist/assets/js/player.js` и `dist/assets/js/ui.js` -- оба файла попадают в dist только при сборке; шаблоны подключают их как `type="module"`
- детали раскладки модулей и контрактов -- [docs/architecture.md](docs/architecture.md)

### Данные песен

- каталог песни `songs/<id>/`: audio.mp3, meta.json, sync.json, необязательная обложка cover.webp (или cover.svg для векторных логотипов, или cover.png)
- каталог собирает [site/_data/songs.js](site/_data/songs.js) с валидацией: битый meta.json или sync.json роняет сборку с понятной ошибкой
- чат-диалог -- [site/_data/dialog.json](site/_data/dialog.json), ссылки на песни -- по id из songs

## Форматы данных

- meta.json: id (совпадает с именем каталога), title, who, order, fragmentStart (секунда, с которой стартует фрагмент). Отдельного конца фрагмента нет: фрагмент -- обычный трек, промотанный до fragmentStart. По умолчанию fragmentStart -- начало припева минус 2 секунды (по sync.json); исключения -- только если владелец попросил другое место
- sync.json: массив `{start, end, text, gap?}` по всем спетым строкам -- единственный источник текста песни (плеер, examples, чат). "gap": true означает отступ перед строкой (конец куплета или припева). Текст и тайминги получает ИИ-транскрибация -- промпт в [docs/TRANSCRIBE.md](docs/TRANSCRIBE.md). В songs-data текст не встраивается: sync.json копируется в dist passthrough-ом, а плеер догружает его fetch-ом при показе трека; в чат и examples текст встраивается на сборке
- обложки и фото -- в webp; векторные логотипы -- svg (квадратный холст, объект по центру: в плеере object-fit: cover обрежет нестандартные пропорции). Исключения: favicon (PNG, важно сглаживание) и og:image ([hero.png](site/assets/img/hero.png) -- соцсети webp не все понимают)
- тире: в видимом тексте сайта -- «—», двойное «--» только в коде и комментариях

## Ловушки (проверено на ошибках)

### Шаблоны и данные

- Nunjucks: тернарник `? :` внутри `{{ }}` не парсится -- только `{% if %}`
- JSON в `<script type="application/json">`: обязательно `{{ songs.index | tojson | safe }}` (фильтр tojson в [eleventy.config.js](eleventy.config.js) заменяет `<` на `\u003c`), иначе кавычки экранируются и браузер не декодирует; в HTML уходит только лёгкий индекс (songs.index), полный каталог с текстом клиенту не встраивается
- у фрагмента и полной версии одной песни общий audio-файл: клики по чипам различаются по data-start, сравнение с текущим -- в [src/player/core.ts](src/player/core.ts), клик-обработчик -- в [src/player/shell.ts](src/player/shell.ts)

### Плеер

- плеер -- один фиксированный элемент: бар и большое окно -- состояния одного `.player` (классы on/open); overflow только clip, не hidden -- панель скроллируемый контейнер, scrollIntoView караоке уезжал содержимым бара
- позиция бара -- inline right/bottom от [src/player/position.ts](src/player/position.ts), якорь по правому нижнему углу: при hover панель подрастает вверх, а не вниз, при зуме и смене вьюпорта от края не уезжает
- по умолчанию панель справа снизу, drag за грип, сохранение в localStorage как `{r, b}` -- отступы от правого и нижнего края, поэтому позиция переживает смену окна и масштаба; старые форматы `{x, b}` и `{x, y}` игнорируются, на мобильных всегда дефолт
- при drag класс .dragging отключает переходы
- окно таскается за верхнюю хваталку отдельно от бара (ключ player-pos-open); после перетаскивания окна бар при сворачивании наследует его позицию
- размеры состояний для JS собраны в [src/shared/constants.ts](src/shared/constants.ts) (400/72 бар, 460/640 окно); в css они приходят переменными, которые выставляют [src/player/position.ts](src/player/position.ts) (--bar-w/--bar-h/--open-w/--open-h/--panel-margin/--panel-radius) и [src/player/cover.ts](src/player/cover.ts) (--cover-size) -- заводить px-дубли констант в css нельзя
- мобильная ветка плеера (фулскрин и без drag) -- ширина до 560px, а на таче также до 640px по ширине или до 560px по высоте: строка `MOBILE_QUERY` собрана в [src/shared/constants.ts](src/shared/constants.ts), в css ветка включается классом is-mobile на панели, который ставит [src/player/shell.ts](src/player/shell.ts) -- media query в css не дублируется
- при открытом окне на мобильной ветке html получает класс player-lock (документ залочен, снимают expand/collapse/finish), окно -- диалог: aria-modal плюс inert на фоне от syncScrollLock
- жесты мобильной ветки -- только вертикальные свайпы: вниз по обложке или шапке -- свернуть, вверх по бару -- развернуть; у .player-top, .player-minibar и .player-cover-box touch-action: none, иначе pointercancel убивает жест
- ширина бара -- проценты и viewSize() из clientWidth, не 100vw/innerWidth: иначе панель наползает на полосу прокрутки и вылезает за контентную колонку
- слушатели старого Audio при переключении трека: guard `if (audio === el)`

### Клиентский код

- клиентский код fail-fast: отсутствие обязательного элемента разметки уронит модуль при инициализации (requireEl в [src/shared/dom.ts](src/shared/dom.ts)), опциональные места ищутся querySelector и обрабатывают null
- до сборки слоёв методы контекста плеера бросают исключение: реальных вызовов до склейки createCore/createShell быть не должно ([src/player/index.ts](src/player/index.ts))
- `npm run dev` стартует esbuild watch и Eleventy одновременно: первое открытие страницы сразу после запуска может не найти бандлы -- обновить; правка TS сама страницу не перезагружает, после правки обновить вручную

### Разметка и css

- CSS `fill: currentColor` сильнее атрибута `fill="none"`: заливные иконки красят точечными селекторами (.player-toggle svg и т.п.), stroke-иконки в эти селекторы включать нельзя
- `-webkit-line-clamp` обрезает и ::after -- клампить внутренний .song-text, подсказку держать на внешнем [data-clamp]
- у img с width/height атрибутами нужен CSS height: auto, иначе растяжение
- ТВ-браузеры (webOS, старый Chromium ~80--83) -- ориентир совместимости css: во flex вместо `gap` -- маргины (`> * + *`), для wrap-рядов трюк с отрицательными маргинами контейнера; `inset` -- только четырьмя сторонами; `overflow: clip` -- только после фолбэка `overflow: hidden`; media-запросы -- только prefix-нотация (`max-width`, правило закреплено в stylelint.config.mjs); `color-mix` и `:has` -- с фолбэком или заменой классом от JS; `dvh` -- только после фолбэка `vh`

### Разработка

- `npx serve` в pty умирает между вызовами терминала; `cmd /c start /min` открывает окно -- не использовать (сервер запускать скрыто, см. ниже)
- браузер не открывает file:// и data:URL -- превью только через сервер

## Проверка изменений

1. `npm run lint` -- всё должно быть чистым (что проверяет каждый инструмент -- [docs/tooling.md](docs/tooling.md)):
```bash
npm run lint        # запускает все три проверки ниже
npm run lint:js     # oxlint (js/ts) + tsc --noEmit (проверка типов)
npm run lint:css    # stylelint, строгое правило цветов
npm run lint:md     # rumdl (markdown, включая проверку ссылок)
```
2. `npm run build` -- Eleventy собирает html, esbuild компилирует TS в два клиентских бандла; сборка должна пройти без ошибок валидации. Для проверки чистоты результата можно удалить или очистить `dist/` и пересобрать
3. браузерный прогон на раздаче `dist/` (сервер запускать скрыто, см. ниже): чат, плеер (фрагмент и полная версия), лента, examples, оферта

## Локальный сервер

Раздавать dist тихо, без открывающихся окон:

```bash
powershell.exe -NoProfile -Command "Start-Process -FilePath 'C:\Program Files\nodejs\npx.cmd' -ArgumentList 'serve','dist','-l','8099' -WorkingDirectory 'C:\Users\serge\Storage\GitHub\AISongs' -WindowStyle Hidden"
```

## Прочее

- коммиты -- Conventional Commits, коммитить и пушить только по явной просьбе
- служебные артефакты (скрипты фавиконки, исходники картинок) -- в `_ignore/`, в деплой они не попадают
- актуальный статус работ и отложенные идеи обсуждаются в задачах и ревью; отдельный plan.md в репозитории не ведётся
- кэш ассетов: hashed-схема (`?v=`, манифест assets.json) отклонена -- замер живого сайта (2026-12-31): первый заход 174 КБ, повторный 7.2 КБ на 304-х и 0.65 с до краски; при no-cache и must-revalidate рассинхрон html и ассетов невозможен, hashed-имена на этом фоне не окупаются. Не заводить `?v=` у ссылок на css/js
- автотесты Playwright отложены: сайт маленький, живые проверки делает MCP-агент перед релизом; вернуться, если волн с заметным риском регрессии станет больше или MCP начнёт подводить
- CI -- [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), две джобы:
  - verify: lint плюс build, гоняется и на PR
  - deploy: заливка dist в Yandex Object Storage, только push в main и после verify
