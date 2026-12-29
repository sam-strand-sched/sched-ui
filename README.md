# sched-ui

Vue-пикер расписаний для планировщика
[`sam-strand-sched/sched`](https://github.com/sam-strand-sched/sched).

Вся семантика «когда» (разбор cron, `days`, `from`/`until`, `next`/`between`/
`count`/`analyze`) — это **WASM-сборка того же Rust-ядра**, что работает на
сервере. В приложении нет своего cron-парсера: пикер только формирует документ
правила, а предпросмотр спрашивает ядро.

## Запуск

```bash
npm run wasm     # собрать wasm-ядро из ../sched (или SCHED_DIR=/путь/к/sched)
npm install
npm run dev      # http://localhost:5173
```

`npm run wasm` кладёт `public/sched_core.wasm` (в git не хранится, собирается из
`crates/sched-wasm`).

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

Предпросмотр показывает:

- ошибки протокола (`validate`);
- периодичность: фиксированный / переменный / неизвестный + интервал (`analyze`);
- сколько срабатываний за 30 дней и их список (`count`, `between`);
- итоговый JSON документа правила.

## Как устроено

```text
src/sched/engine.js        загрузка wasm + вызовы ops (validate/rule_next/between/prev/count/analyze)
src/components/SchedulePicker.vue   режимы -> документ правила
src/components/DaysCalendar.vue     выбор дней кликами (как в календаре)
src/components/SchedulePreview.vue  ошибки, cadence, срабатывания
```

Обмен с wasm — `sched_alloc` / `sched_call` / `sched_free` / `sched_free_result`
с JSON-строками; контракт описан в `crates/sched-wasm` репозитория `sched`.

## CI

`.github/workflows/ci.yml` клонирует `sched`, собирает `sched-wasm` и делает
`npm run build`.
