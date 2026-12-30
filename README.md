# sched-ui

Vue-пикер расписаний для планировщика `sched`.

Вся семантика «когда» (разбор cron, `days`, `from`/`until`, `next`/`between`/
`count`/`analyze`) — нативное **JS-ядро** `src/sched/core.js`: без wasm, без
зависимостей и без загрузки чего-либо по сети. Пикер только формирует документ
правила, а предпросмотр спрашивает ядро.

Контракт и эталонные ответы — репозиторий
[`sam-strand-sched/sched-spec`](https://github.com/sam-strand-sched/sched-spec):
протокол v1 + 87 ручных векторов + 2000 золотых кейсов. Тесты этого
репозитория гоняют их через `core.js`.

Календарь в режиме «Дни в календаре» — это `vue-datepicker`
([Sam-Strand-org/vue-datepicker](https://github.com/Sam-Strand-org/vue-datepicker),
`multi-dates` + `inline`), а не самописный компонент.

## Запуск

Пакеты-соседи (`vue-datepicker`, `vite-vue-svg`, ...) подключены через
`workspace:*`, поэтому нужен локальный pnpm-воркспейс рядом с репозиториями:

```text
org/                       ← корень воркспейса (pnpm-workspace.yaml)
  sched-spec/              ← протокол, векторы и эталонные ответы (контракт)
  sched-ui/                ← этот репозиторий
  date-time/               ← date-time-js (формат моментов для ClickHouse)
  vue-datepicker/          ← Sam-Strand-org/vue-datepicker
  vite-vue-svg/            ← Sam-Strand-org/vite-vue-svg (нужен для иконок)
  vite-preset/             ← Sam-Strand-org/vite-preset (для сборки датапикера)
  mkon-js/                 ← Sam-Strand-org/mkon-js (зависимость vite-preset)
```

`pnpm-workspace.yaml` в `org/`:

```yaml
packages:
  - sched-ui
  - vue-datepicker
  - vite-preset
  - vite-vue-svg
  - mkon-js
allowBuilds:
  esbuild: true
```

Сборка и запуск:

```bash
cd ..
pnpm install                       # ставит зависимости всего воркспейса
pnpm --filter vite-vue-svg build   # один раз: dist для плагина иконок
pnpm --filter sched-ui dev         # http://localhost:5173
pnpm --filter sched-ui test        # векторы и золотой корпус из ../sched-spec
```

В `vite.config.js` два неочевидных момента, которые нужны для датапикера:

- `resolve.alias: { "vue-datepicker": "../vue-datepicker/src/index.ts" }` —
  берём исходники (dist в репозитории датапикера не лежит);
- `vue({ script: { fs } })` — SFC датапикера объявляют пропсы через
  `defineProps<ИмпортированныеТипы>()`, `@vue/compiler-sfc` нужен доступ к ФС.

## Что умеет

| Режим пикера | Документ правила |
|---|---|
| Каждый день | `{"kind": "cron", "expr": "0 9 * * *"}` |
| По дням недели | `{"kind": "cron", "expr": "0 9 * * mon,tue,wed,thu,fri"}` |
| Каждое N-е число | `{"kind": "cron", "expr": "0 9 15 * *"}` |
| Каждый N-й час | `{"kind": "cron", "expr": "0 */2 * * *"}` |
| Дни в календаре | `{"kind": "days", "days": ["2027-01-10..2027-01-12"], "times": ["09:00", "18:00"]}` |
| Своё выражение | `{"kind": "cron", "expr": "..."}` |

У любого режима можно задать `from` / `until` (даты; `until` не включительно).
Выбранные в календаре дни склеиваются в диапазоны (`10..12`).

Предпросмотр показывает:

- ошибки протокола (`validate`);
- периодичность: фиксированный / переменный / неизвестный + интервал (`analyze`);
- сколько срабатываний за 30 дней и их список (`count`, `between`);
- календарь с точками на днях, где есть срабатывания, и временами по выбранному
  дню (`ScheduleCalendar`, `between`);
- итоговый JSON документа правила.

## Как устроено

```text
src/sched/core.js                  ядро: правило, cron/days/interval/dates/union, handle(запрос, now)
src/sched/engine.js                обёртка над ядром (validate/next/prev/between/count/analyze) + работа с временем
src/sched/conformance.mjs          node-раннер: векторы и золотой корпус из sched-spec
src/components/SchedulePicker.vue   режимы -> документ правила (календарь — vue-datepicker)
src/components/ScheduleCalendar.vue календарь с точками срабатываний и временами дня
src/components/SchedulePreview.vue  ошибки, cadence, срабатывания
```

Внутри ядра время — целые секунды «наивного» времени (epoch-секунды через
UTC-арифметику), поэтому локальный часовой пояс и перевод стрелок расчёт не
ломают: протокол живёт в локальном серверном времени без зон.

Размер ядра: `core.js` — 31 КБ как есть, **14,5 КБ минифицировано, 4,8 КБ gzip**
(для сравнения: прежняя wasm-сборка того же ядра — 180 КБ файла и 76 КБ gzip).

## Тесты

```bash
pnpm --filter sched-ui test      # = node src/sched/conformance.mjs
```

Раннер ищет спеку в `SCHED_SPEC_DIR`, затем в соседнем каталоге `../sched-spec`:

```bash
git clone https://github.com/sam-strand-sched/sched-spec.git ../sched-spec
```

Проверяется 86 векторов (частичная сверка ответа) и 2000 золотых кейсов
(полная сверка; тексты `message`/`reason` контрактом не являются и
нормализуются перед сравнением).

## CI

`.github/workflows/ci.yml`: клонирует `sched-spec` и гоняет
`node src/sched/conformance.mjs` (векторы + золотой корпус). Полной сборки
`pnpm build` в CI пока нет: для иконок датапикера нужен приватный
`vite-vue-svg` — либо сделать его публичным, либо добавить токен в секреты.
