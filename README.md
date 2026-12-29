# sched-ui

Vue-пикер расписаний для планировщика
[`sam-strand-sched/sched`](https://github.com/sam-strand-sched/sched).

Вся семантика «когда» (разбор cron, `days`, `from`/`until`, `next`/`between`/
`count`/`analyze`) — это **WASM-сборка того же Rust-ядра**, что работает на
сервере. В приложении нет своего cron-парсера: пикер только формирует документ
правила, а предпросмотр спрашивает ядро.

Календарь в режиме «Дни в календаре» — это `vue-datepicker`
([Sam-Strand-org/vue-datepicker](https://github.com/Sam-Strand-org/vue-datepicker),
`multi-dates` + `inline`), а не самописный компонент.

## Запуск

Пакеты-соседи (`vue-datepicker`, `vite-vue-svg`, ...) подключены через
`workspace:*`, поэтому нужен локальный pnpm-воркспейс рядом с репозиториями:

```text
org/                       ← корень воркспейса (pnpm-workspace.yaml)
  sched/                   ← Rust-ядро (cargo)
  sched-ui/                ← этот репозиторий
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
pnpm --filter sched-ui wasm        # wasm-ядро из ../sched → public/sched_core.wasm
pnpm --filter sched-ui dev         # http://localhost:5173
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
- итоговый JSON документа правила.

## Как устроено

```text
src/sched/engine.js                загрузка wasm + ops (validate/rule_next/between/prev/count/analyze)
src/components/SchedulePicker.vue  режимы -> документ правила (календарь — vue-datepicker)
src/components/SchedulePreview.vue ошибки, cadence, срабатывания
```

Обмен с wasm — `sched_alloc` / `sched_call` / `sched_free` / `sched_free_result`
с JSON-строками; контракт описан в `crates/sched-wasm` репозитория `sched`.

Размер ядра: `scripts/build-wasm.sh` собирает профилем `wasm` (в репозитории
`sched` — `opt-level = "z"`, LTO, `panic = "abort"`, `strip`) и дополнительно
прогоняет `wasm-opt -Oz`, если он есть в `PATH`
(`npm i -g --prefix ~/.local binaryen`). Итог: ~180 КБ файла / ~76 КБ gzip
вместо ~410 КБ у обычного `--release`.

## CI

`.github/workflows/ci.yml`: клонирует `sched`, ставит `binaryen` и собирает
wasm через `scripts/build-wasm.sh`; `vue-datepicker` — публичный пакет. Полной сборки `pnpm build` в CI пока нет:
для иконок датапикера нужен приватный `vite-vue-svg` — либо сделать его
публичным, либо добавить токен в секреты.
