// Обёртка над вычислительными операциями ядра sched.
//
// Ядро — нативный JS (`core.js`): ни wasm, ни загрузки по сети, ни биндингов.
// Здесь только удобные вызовы с текущим локальным временем и разбор ответа.

import { toDateTime } from "date-time";
import { handle } from "./core.js";

/** Движок уже в бандле: функция осталась ради привычного `await initEngine()`. */
export async function initEngine() {
  return api;
}

/** Текущее локальное время в формате протокола `YYYY-MM-DDTHH:MM:SS`. */
export function localNow() {
  return formatLocal(new Date());
}

/** `Date` → `YYYY-MM-DDTHH:MM:SS` в локальном времени (через `date-time`). */
export function formatLocal(date) {
  const value = toDateTime(date);
  return value ? value.replace(" ", "T") : "";
}

/** Прибавляет дни к моменту протокола. */
export function addDays(moment, days) {
  const date = new Date(moment);
  date.setDate(date.getDate() + days);
  return formatLocal(date);
}

/** Момент протокола (без смещения) → Date с теми же «стенными» числами. */
export function parseLocal(moment) {
  const match = String(moment ?? "").match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/,
  );
  if (!match) return null;
  return new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4] ?? 0),
    Number(match[5] ?? 0),
    Number(match[6] ?? 0),
  );
}

/** Длительность в секундах → короткая запись вида «1д 2ч 3м». */
export function formatSeconds(seconds) {
  const parts = [];
  let rest = seconds;
  for (const [label, size] of [["д", 86_400], ["ч", 3600], ["м", 60], ["с", 1]]) {
    const value = Math.floor(rest / size);
    if (value) parts.push(`${value}${label}`);
    rest %= size;
  }
  return parts.join(" ") || "0с";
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

/** Срабатывания правила в [from, to) как Date с «стенными» числами. */
export function occurrencesBetween(rule, from, to, limit = 100_000) {
  try {
    const result = api.between(rule, formatLocal(from), formatLocal(to), limit);
    return (result.occurrences ?? []).map(parseLocal).filter(Boolean);
  } catch {
    return [];
  }
}
