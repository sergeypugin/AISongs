# AGENTS.md -- правила работы с проектом AISongs

Для агентов и новых разработчиков: как устроен проект, что и как менять,
как проверять. Дизайн-правила отдельно -- в [DESIGN.md](DESIGN.md), читать
перед любой правкой внешнего вида.

## Стек и структура

- Eleventy 3.2.0, Node 26. Шаблоны и данные -- в `site/`, клиентский код --
  в `src/`, сборка -- `npm run build` (Eleventy + esbuild), вывод в `dist/`
  (в git не хранится). Деплой -- GitHub Actions в Yandex Object Storage на
  pesnya-ot-dushi.ru
- страницы: [site/index.njk](site/index.njk), [site/examples.njk](site/examples.njk),
  [site/oferta.md](site/oferta.md), [site/error.njk](site/error.njk);
  общий каркас `site/_includes/base.njk` (+ head, header, footer), чат главной --
  `site/_includes/chat.njk`, общие иконки -- svg-файлы в
  `site/_includes/icons/` (вывод шорткодом `{% icon "play", 18 %}` из
  eleventy.config.js), плеер (плавающая панель, songs-data) -- целиком
  в `site/_includes/player.njk`, подключается одной строкой из base.njk
- стили: `site/assets/css/` -- tokens.css (единственный источник цветов),
  base.css (каркас), blocks.css (блоки), chat.css (чат), плеер -- четырьмя
  слоями: player.css (каркас панели, морф, тост), player-bar.css (бар),
  player-window.css (каркас окна, контроли), player-stage.css (обложка,
  текст, очередь), fonts.css. В вёрстке цветов хардкодить нельзя,
  только var(--...) из tokens.css -- правило теперь гоняет stylelint
  (color-no-hex + запрет rgb/hsl вне tokens.css; производные оттенки --
  через color-mix от токенов), тени и полупрозрачные подложки -- тоже
  токены (--shadow-*, --bg-glass, --sheen, --eq-backdrop, --mask-solid)
- клиентский код: `src/shared/` -- типы, константы и общие утилиты;
  `src/player/` -- точка входа `index.ts`, ядро аудио `core.ts`, оболочка
  окна `shell.ts` и листовые модули позиции, очереди, текста, обложки,
  цветов и share; `src/ui/` -- лента, сворачивание текста и кнопка «наверх».
  `build/esbuild.mjs` собирает два бандла `dist/assets/js/player.js` и
  `dist/assets/js/ui.js`; шаблоны подключают их как `type="module"`
- песни: `songs/<id>/` -- audio.mp3, meta.json, sync.json, необязательная
  обложка cover.webp (или cover.svg для векторных логотипов, или cover.png).
  Каталог собирает `site/_data/songs.js`
  с валидацией: битый meta.json или sync.json роняет сборку с понятной ошибкой
- чат-диалог: `site/_data/dialog.json`, ссылки на песни -- по id из songs

## Форматы данных

- meta.json: id (совпадает с именем каталога), title, who, order,
  fragmentStart (секунда, с которой стартует фрагмент).
  Отдельного конца фрагмента нет: фрагмент -- обычный трек, промотанный
  до fragmentStart
- sync.json: массив {start, end, text, gap?} по всем спетым строкам --
  единственный источник текста песни (плеер, examples, чат). "gap": true
  означает отступ перед строкой (конец куплета/припева). Текст и тайминги
  получает ИИ-транскрибация -- промпт в [TRANSCRIBE.md](TRANSCRIBE.md)
- обложки и фото -- в webp; векторные логотипы -- svg (квадратный холст,
  объект по центру: в плеере object-fit: cover обрежет нестандартные пропорции).
  Исключения: favicon (PNG, важно сглаживание)
  и og:image (hero.png -- соцсети webp не все понимают)
- тире: в видимом тексте сайта -- «—», двойное «--» только в коде и комментариях

## Ловушки (проверено на ошибках)

- Nunjucks: тернарник `? :` внутри `{{ }}` не парсится -- только `{% if %}`
- JSON в `<script type="application/json">`: обязательно
  `{{ songs.all | tojson | safe }}` (фильтр tojson в eleventy.config.js
  заменяет `<` на \u003c), иначе кавычки экранируются и браузер не декодирует
- у фрагмента и полной версии одной песни общий audio-файл: клики по чипам
  различаются по data-start, сравнение с текущим -- в `src/player/core.ts`,
  клик-обработчик -- в `src/player/shell.ts`
- плеер -- один фиксированный элемент: бар и большое окно -- состояния одного
  .player (классы on/open); overflow только clip, не hidden -- панель
  скроллируемый контейнер, scrollIntoView караоке уезжал содержимым бара
- позиция бара -- inline left/bottom от `src/player/position.ts` (якорь по нижнему
  краю: при hover панель подрастает вверх, а не вниз; по умолчанию справа
  снизу, drag за грип, сохранение в localStorage как {x, b}, старый формат
  {x, y} игнорируется, на мобильных всегда дефолт); при drag класс .dragging
  отключает переходы; окно таскается за верхнюю хваталку отдельно от бара
  (player-pos-open); после перетаскивания окна бар при сворачивании наследует
  его позицию; размеры состояний для JS собраны в `src/shared/constants.ts`
  (400/72 бар, 460/640 окно), CSS пока дублирует значения до волны 3 --
  менять синхронно; мобильная ветка плеера (фулскрин и без drag) -- ширина
  <= 560px, а на таче также до 640px по ширине или до 560px по высоте:
  строка `MOBILE_QUERY` собрана в `src/shared/constants.ts`, CSS пока
  дублирует media query до волны 3; при открытом окне на этой ветке html
  получает класс player-lock
  (документ залочен, снимают expand/collapse/finish), окно -- диалог
  (aria-modal + inert на фоне от syncScrollLock); жесты мобильной ветки --
  только вертикальные свайпы: вниз по обложке/шапке -- свернуть, вверх
  по бару -- развернуть (у .player-top, .player-minibar и .player-cover-box
  touch-action: none, иначе pointercancel убивает жест); ширина бара -- проценты
  и viewSize() из clientWidth, не 100vw/innerWidth (иначе панель наползает
  на полосу прокрутки и вылезает за контентную колонку)
- CSS `fill: currentColor` сильнее атрибута `fill="none"`: заливные иконки
  красят точечными селекторами (.player-toggle svg и т.п.), stroke-иконки
  в эти селекторы включать нельзя
- клиентский код fail-fast: отсутствие обязательного элемента разметки
  уронит модуль при инициализации (requireEl в `src/shared/dom.ts`),
  опциональные места ищутся querySelector и обрабатывают null
- `npm run dev` стартует esbuild watch и Eleventy одновременно: первое
  открытие страницы сразу после запуска может не найти бандлы -- обновить;
  правка TS сама страницу не перезагружает, после правки обновить вручную
- слушатели старого Audio при переключении трека: guard `if (audio === el)`
- `-webkit-line-clamp` обрезает и ::after -- клампить внутренний .song-text,
  подсказку держать на внешнем [data-clamp]
- у img с width/height атрибутами нужен CSS height: auto, иначе растяжение

## Проверка изменений

1. `npm run lint` -- oxlint (js/ts) + `tsc --noEmit`, stylelint (css,
   строгое правило цветов), rumdl (markdown) -- всё должно быть чистым
2. `npm run build` -- Eleventy собирает html и esbuild компилирует TS в два
   клиентских бандла; сборка должна пройти без ошибок валидации. Для проверки
   чистоты результата можно удалить или очистить `dist/` и пересобрать
3. браузерный прогон на раздаче `dist/` (сервер запускать скрыто, см. ниже):
   чат, плеер (фрагмент и полная версия), лента, examples, оферта

## Локальный сервер

Раздавать dist тихо, без открывающихся окон:

```bash
powershell.exe -NoProfile -Command "Start-Process -FilePath 'C:\Program Files\nodejs\npx.cmd' -ArgumentList 'serve','dist','-l','8099' -WorkingDirectory 'C:\Users\serge\Storage\GitHub\AISongs' -WindowStyle Hidden"
```

`npx serve` вpty умирает между вызовами терминала; `cmd /c start /min`
открывает окно -- не использовать. Браузер не открывает file:// и data:URL --
превью только через сервер.

## Прочее

- коммиты -- Conventional Commits, коммитить и пушить только по явной просьбе
- CI -- `.github/workflows/deploy.yml`, две джобы: verify (lint + build,
  гоняется и на PR) и deploy (заливка dist в Yandex Object Storage,
  только push в main, после verify)
- служебные артефакты (скрипты фавиконки, исходники картинок) -- в `_ignore/`,
  в деплой они не попадают
- актуальный статус работ и отложенные идеи обсуждаются в задачах/ревью;
  отдельный plan.md в репозитории не ведётся
