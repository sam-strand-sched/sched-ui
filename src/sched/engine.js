// Обёртка над вычислительными операциями ядра sched.
//
// Ядро — нативный JS (`core.js`): ни wasm, ни загрузки по сети, ни биндингов.
// Здесь только удобные вызовы с текущим локальным временем и разбор ответа.

import { handle } from "./core.js";

/** Движок уже в бандле: функция осталась ради привычного `await initEngine()`. */
export async function initEngine() {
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
  const response = handle({ ...request, now: localNow() }, null);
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
  between: (rule, from, to, limit = 100) => call({ op: "between", rule, from, to, limit }),
  /** Сколько срабатываний в [from, to); null — больше, чем cap. */
  count: (rule, from, to, cap = 1_000_000) => call({ op: "count", rule, from, to, cap }).count,
  /** Периодичность: fixed / variable / unknown + дельты. */
  analyze: (rule, from, to) => call({ op: "analyze", rule, from, to }),
};
