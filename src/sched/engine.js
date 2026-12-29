// Загрузка wasm-ядра sched и обёртка над его вычислительными операциями.
//
// Вся семантика «когда» — в wasm (тот же Rust, что на сервере). Здесь только
// передача JSON-строк и разбор ответа: никаких своих cron-парсеров.

let wasm = null;

/** Загружает wasm из public/sched_core.wasm и возвращает API. */
export async function initEngine(url = "/sched_core.wasm") {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`не удалось загрузить ${url}: ${response.status}`);
  }
  const bytes = await response.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, {});
  wasm = instance.exports;
  return api;
}

/** Текущее локальное время в формате протокола `YYYY-MM-DDTHH:MM:SS`. */
export function localNow() {
  return formatLocal(new Date());
}

/** `Date` → `YYYY-MM-DDTHH:MM:SS` в локальном времени. */
export function formatLocal(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

/** Прибавляет дни к моменту протокола. */
export function addDays(moment, days) {
  const date = new Date(moment);
  date.setDate(date.getDate() + days);
  return formatLocal(date);
}

function call(request) {
  if (!wasm) {
    throw new Error("движок не инициализирован: вызовите initEngine()");
  }
  const encoder = new TextEncoder();
  const data = encoder.encode(JSON.stringify({ ...request, now: localNow() }));

  const ptr = wasm.sched_alloc(data.length);
  new Uint8Array(wasm.memory.buffer, ptr, data.length).set(data);
  const resultPtr = wasm.sched_call(ptr, data.length);
  wasm.sched_free(ptr, data.length);

  // ответ: [длина: u32 LE][UTF-8 JSON]; буфер памяти мог переехать — читаем заново
  const view = new DataView(wasm.memory.buffer, resultPtr);
  const length = view.getUint32(0, true);
  const text = new TextDecoder().decode(
    new Uint8Array(wasm.memory.buffer, resultPtr + 4, length),
  );
  wasm.sched_free_result(resultPtr);

  const response = JSON.parse(text);
  if (!response.ok) {
    const error = new Error(response.error?.message ?? "ошибка планировщика");
    error.code = response.error?.code;
    throw error;
  }
  return response.result;
}

export const api = {
  /** Ошибки протокола для правила (пустой список — всё хорошо). */
  validate: (rule) => call({ op: "validate", rule }).errors,
  /** Ближайшее срабатывание строго после `after` (по умолчанию — после «сейчас»). */
  next: (rule, after) => call({ op: "rule_next", rule, after }).occurrence,
  /** Предыдущее срабатывание строго до `before`. */
  prev: (rule, before) => call({ op: "prev", rule, before }).occurrence,
  /** Срабатывания в [from, to): { occurrences, truncated }. */
  between: (rule, from, to, limit = 100) =>
    call({ op: "between", rule, from, to, limit }),
  /** Сколько срабатываний в [from, to); null — больше, чем cap. */
  count: (rule, from, to, cap) => call({ op: "count", rule, from, to, cap }).count,
  /** Периодичность: fixed / variable / unknown + дельты. */
  analyze: (rule, from, to) => call({ op: "analyze", rule, from, to }),
};
