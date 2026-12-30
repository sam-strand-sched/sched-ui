// Ядро планировщика sched на чистом JavaScript: без wasm и без зависимостей.
//
// Протокол и эталонные ответы — репозиторий sched-spec (spec/protocol.md,
// vectors/, golden/). Этот файл — независимая реализация того же контракта:
// документ правила, поиск срабатываний (cron / days / interval / dates / union),
// анализ периодичности и операция handle(запрос, now) — как compute::handle
// в эталонной реализации.
//
// Время внутри — целые секунды «наивного» времени: epoch-секунды, посчитанные
// через UTC-арифметику, поэтому локальный часовой пояс и перевод стрелок на
// ядро не влияют (в протоколе время всегда локальное серверное и наивное).

const DAY = 86400;

// ------------------------------------------------------------------ время

const MOMENT_T_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})T(\d{1,2}):(\d{1,2}):(\d{1,2})$/;
const MOMENT_SPACE_RE = /^(\d{4})-(\d{1,2})-(\d{1,2}) (\d{1,2}):(\d{1,2}):(\d{1,2})$/;
const DATE_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
const TIME_RE = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/;

/** Номер дня (секунды/86400) для календарной даты; `null` для несуществующей. */
function daysFromCivil(year, month, day) {
  const probe = new Date(0);
  probe.setUTCHours(0, 0, 0, 0);
  probe.setUTCFullYear(year, month - 1, day);
  if (
    Number.isNaN(probe.getTime()) ||
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() + 1 !== month ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return Math.floor(probe.getTime() / 86400000);
}

/** Календарные части дня по номеру дня; `null` за пределами дат JS. */
function civilFromDays(z) {
  const date = new Date(z * 86400000);
  if (Number.isNaN(date.getTime())) return null;
  return {
    y: date.getUTCFullYear(),
    m: date.getUTCMonth() + 1,
    d: date.getUTCDate(),
    dow: date.getUTCDay(),
  };
}

function buildMoment(year, month, day, hour = 0, minute = 0, second = 0) {
  const z = daysFromCivil(year, month, day);
  if (z === null || hour > 23 || minute > 59 || second > 59) return null;
  return z * DAY + hour * 3600 + minute * 60 + second;
}

/** Полный момент поля правила: `T` или пробел, как у `date-time`. */
export function parseMoment(text) {
  if (typeof text !== "string") return null;
  const match = MOMENT_T_RE.exec(text) || MOMENT_SPACE_RE.exec(text);
  if (!match) return null;
  const [, y, mo, d, h, mi, s] = match.map(Number);
  return buildMoment(y, mo, d, h, mi, s);
}

/** Момент как операнд операции: `T` или пробел, либо дата (полночь). */
export function parseNaive(text) {
  if (typeof text !== "string") return null;
  const match = MOMENT_T_RE.exec(text) || MOMENT_SPACE_RE.exec(text);
  if (match) {
    const [, y, mo, d, h, mi, s] = match.map(Number);
    return buildMoment(y, mo, d, h, mi, s);
  }
  const date = DATE_RE.exec(text);
  if (!date) return null;
  const [, y, mo, d] = date.map(Number);
  return buildMoment(y, mo, d);
}

function parseDateParts(text) {
  if (typeof text !== "string") return null;
  const date = DATE_RE.exec(text);
  if (!date) return null;
  const [, y, mo, d] = date.map(Number);
  return daysFromCivil(y, mo, d);
}

function parseTimeOfDay(text) {
  if (typeof text !== "string") return null;
  const match = TIME_RE.exec(text);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = match[3] === undefined ? 0 : Number(match[3]);
  if (hour > 23 || minute > 59 || second > 59) return null;
  return [hour, minute, second];
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

/** Каноническая запись момента: `YYYY-MM-DDTHH:MM:SS`. */
export function iso(seconds) {
  const z = Math.floor(seconds / DAY);
  const day = civilFromDays(z);
  if (!day) return "";
  const rest = seconds - z * DAY;
  const hour = Math.floor(rest / 3600);
  const minute = Math.floor((rest % 3600) / 60);
  const second = rest % 60;
  return (
    `${String(day.y).padStart(4, "0")}-${pad2(day.m)}-${pad2(day.d)}` +
    `T${pad2(hour)}:${pad2(minute)}:${pad2(second)}`
  );
}

// ---------------------------------------------------------------- ошибки

const INVALID_SYNTAX = "invalid_syntax";
const INVALID_RANGE = "invalid_range";
const UNSUPPORTED_KIND = "unsupported_kind";
const UNSUPPORTED_OP = "unsupported_op";

/** Ошибка правила: код протокола + текст. */
export class RuleError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// ------------------------------------------------------------------- cron

const MONTH_NAMES = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const DOW_NAMES = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

function parseUint(token) {
  const text = token.trim().replace(/^\+/, "");
  if (!/^\d+$/.test(text)) return null;
  return Number(text);
}

function parseCronValue(token, min, max, names) {
  const text = token.trim();
  if (names) {
    const named = names[text.toLowerCase()];
    if (named !== undefined) return named;
  }
  const value = parseUint(text);
  if (value === null) throw new RuleError(INVALID_SYNTAX, `bad value \`${text}\``);
  if (value < min || value > max) {
    throw new RuleError(INVALID_RANGE, `value \`${text}\` is out of range ${min}..=${max}`);
  }
  return value;
}

function parseCronField(field, min, max, names, wrapSunday) {
  const values = new Set();
  for (const part of field.split(",")) {
    const item = part.trim();
    if (!item) throw new RuleError(INVALID_SYNTAX, `empty item in field \`${field}\``);

    let base = item;
    let step = null;
    const slash = item.indexOf("/");
    if (slash !== -1) {
      base = item.slice(0, slash).trim();
      const raw = item.slice(slash + 1);
      step = parseUint(raw);
      if (step === null) throw new RuleError(INVALID_SYNTAX, `bad step \`${raw}\` in \`${field}\``);
      if (step === 0) {
        throw new RuleError(INVALID_RANGE, `step must be greater than zero in \`${field}\``);
      }
    }

    let start;
    let end;
    if (base === "*") {
      start = min;
      end = max;
    } else if (base.includes("-")) {
      const [left, right] = base.split("-", 2);
      start = parseCronValue(left, min, max, names);
      end = parseCronValue(right, min, max, names);
    } else {
      const value = parseCronValue(base, min, max, names);
      // `5/2` — от значения до максимума с шагом
      start = value;
      end = step === null ? value : max;
    }

    if (start > end) throw new RuleError(INVALID_RANGE, `range \`${base}\` in \`${field}\` is empty`);

    for (let current = start; current <= end; current += step ?? 1) {
      values.add(wrapSunday && current === 7 ? 0 : current);
    }
  }
  if (values.size === 0) throw new RuleError(INVALID_SYNTAX, `field \`${field}\` is empty`);
  return [...values].sort((a, b) => a - b);
}

export function parseCron(expr) {
  const fields = expr.split(/\s+/).filter((part) => part.length > 0);
  if (fields.length !== 5) {
    throw new RuleError(
      INVALID_SYNTAX,
      "cron must have exactly 5 fields (minutes hours day-of-month month day-of-week), " +
        `got ${fields.length}`,
    );
  }
  return {
    minutes: parseCronField(fields[0], 0, 59, null, false),
    hours: parseCronField(fields[1], 0, 23, null, false),
    daysOfMonth: parseCronField(fields[2], 1, 31, null, false),
    months: parseCronField(fields[3], 1, 12, MONTH_NAMES, false),
    daysOfWeek: parseCronField(fields[4], 0, 7, DOW_NAMES, true),
    // Поле — «звёздочка», если начинается с `*` (включая `*/N`)
    domRestricted: !fields[2].startsWith("*"),
    dowRestricted: !fields[4].startsWith("*"),
  };
}

function cronMatchesDay(spec, day) {
  const domOk = spec.daysOfMonth.includes(day.d);
  const dowOk = spec.daysOfWeek.includes(day.dow);
  return spec.domRestricted && spec.dowRestricted ? domOk || dowOk : domOk && dowOk;
}

function nextIn(values, value) {
  for (const candidate of values) if (candidate >= value) return candidate;
  return null;
}

function prevIn(values, value) {
  for (let index = values.length - 1; index >= 0; index -= 1) {
    if (values[index] <= value) return values[index];
  }
  return null;
}

const SEARCH_LIMIT = 1_000_000;

export function cronNext(spec, after) {
  let z = Math.floor(after / DAY);
  let hour = Math.floor((after - z * DAY) / 3600);
  let minute = Math.floor(((after - z * DAY) % 3600) / 60) + 1;
  if (minute >= 60) {
    minute = 0;
    hour += 1;
    if (hour >= 24) {
      hour = 0;
      z += 1;
    }
  }

  for (let step = 0; step < SEARCH_LIMIT; step += 1) {
    const day = civilFromDays(z);
    if (!day) return null;

    if (!spec.months.includes(day.m)) {
      const year = day.m === 12 ? day.y + 1 : day.y;
      const month = day.m === 12 ? 1 : day.m + 1;
      const next = daysFromCivil(year, month, 1);
      if (next === null) return null;
      z = next;
      hour = 0;
      minute = 0;
      continue;
    }

    if (!cronMatchesDay(spec, day)) {
      z += 1;
      hour = 0;
      minute = 0;
      continue;
    }

    const foundHour = nextIn(spec.hours, hour);
    if (foundHour === null) {
      z += 1;
      hour = 0;
      minute = 0;
      continue;
    }
    if (foundHour !== hour) {
      hour = foundHour;
      minute = 0;
    }

    const foundMinute = nextIn(spec.minutes, minute);
    if (foundMinute === null) {
      hour += 1;
      if (hour >= 24) {
        hour = 0;
        z += 1;
      }
      minute = 0;
      continue;
    }
    return z * DAY + hour * 3600 + foundMinute * 60;
  }
  return null;
}

export function cronPrev(spec, before) {
  let z = Math.floor(before / DAY);
  const inDay = before - z * DAY;
  let hour = Math.floor(inDay / 3600);
  let minute = Math.floor((inDay % 3600) / 60);
  let second = inDay % 60;

  // Секунды всегда `00`: если `before` попал точно на минуту — шагаем назад
  if (second === 0) {
    if (minute === 0) {
      if (hour === 0) {
        z -= 1;
        hour = 23;
      } else {
        hour -= 1;
      }
      minute = 59;
    } else {
      minute -= 1;
    }
  }

  for (let step = 0; step < SEARCH_LIMIT; step += 1) {
    const day = civilFromDays(z);
    if (!day) return null;

    if (!spec.months.includes(day.m)) {
      const year = day.m === 1 ? day.y - 1 : day.y;
      const month = day.m === 1 ? 12 : day.m - 1;
      const nextMonth = daysFromCivil(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1, 1);
      if (nextMonth === null) return null;
      z = nextMonth - 1;
      hour = 23;
      minute = 59;
      continue;
    }

    if (!cronMatchesDay(spec, day)) {
      z -= 1;
      hour = 23;
      minute = 59;
      continue;
    }

    const foundHour = prevIn(spec.hours, hour);
    if (foundHour === null) {
      z -= 1;
      hour = 23;
      minute = 59;
      continue;
    }
    if (foundHour !== hour) {
      hour = foundHour;
      minute = 59;
    }

    const foundMinute = prevIn(spec.minutes, minute);
    if (foundMinute === null) {
      if (hour === 0) {
        z -= 1;
        hour = 23;
      } else {
        hour -= 1;
      }
      minute = 59;
      continue;
    }
    return z * DAY + hour * 3600 + foundMinute * 60;
  }
  return null;
}

// ------------------------------------------------------------------- days

export function parseDays(days, times) {
  if (!days.length) throw new RuleError(INVALID_SYNTAX, "days must contain at least one date or span");
  if (!times.length) throw new RuleError(INVALID_SYNTAX, "times must contain at least one time of day");

  const spans = days
    .map((span) => {
      const text = String(span).trim();
      const dotdot = text.indexOf("..");
      const left = dotdot === -1 ? text : text.slice(0, dotdot).trim();
      const right = dotdot === -1 ? null : text.slice(dotdot + 2).trim();
      const start = parseDateParts(left);
      if (start === null) throw new RuleError(INVALID_SYNTAX, `invalid days rule: bad date \`${left}\``);
      const end = right === null ? start : parseDateParts(right);
      if (end === null) throw new RuleError(INVALID_SYNTAX, `invalid days rule: bad date \`${right}\``);
      if (start > end) {
        throw new RuleError(INVALID_RANGE, `days range is empty: span \`${text}\` starts after it ends`);
      }
      return [start, end];
    })
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  // Пересекающиеся и примыкающие отрезки склеиваем
  const ranges = [];
  for (const [start, end] of spans) {
    const last = ranges[ranges.length - 1];
    if (last && start <= last[1] + 1) {
      if (end > last[1]) last[1] = end;
      continue;
    }
    ranges.push([start, end]);
  }

  const parsedTimes = times.map((value) => {
    const parsed = parseTimeOfDay(String(value).trim());
    if (parsed === null) {
      throw new RuleError(INVALID_SYNTAX, `invalid days rule: bad time of day \`${value}\``);
    }
    return parsed;
  });
  const unique = [...new Set(parsedTimes.map((time) => time.join(":")))]
    .map((key) => key.split(":").map(Number))
    .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);

  return { ranges, times: unique };
}

export function daysNext(spec, after) {
  const firstDay = Math.floor(after / DAY);
  for (const [start, end] of spec.ranges) {
    let z = Math.max(start, firstDay);
    if (z > end) continue;
    for (;;) {
      for (const [hour, minute, second] of spec.times) {
        const candidate = z * DAY + hour * 3600 + minute * 60 + second;
        if (candidate > after) return candidate;
      }
      z += 1;
      if (z > end) break;
    }
  }
  return null;
}

export function daysPrev(spec, before) {
  const lastDay = Math.floor(before / DAY);
  for (let index = spec.ranges.length - 1; index >= 0; index -= 1) {
    const [start, end] = spec.ranges[index];
    let z = Math.min(end, lastDay);
    if (z < start) continue;
    for (;;) {
      for (let t = spec.times.length - 1; t >= 0; t -= 1) {
        const [hour, minute, second] = spec.times[t];
        const candidate = z * DAY + hour * 3600 + minute * 60 + second;
        if (candidate < before) return candidate;
      }
      z -= 1;
      if (z < start) break;
    }
  }
  return null;
}

// ------------------------------------------------------------------ правило

const KINDS = ["cron", "days", "interval", "dates", "union"];

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function checkFields(document, allowed) {
  for (const key of Object.keys(document)) {
    if (!allowed.includes(key)) {
      throw new RuleError(
        INVALID_SYNTAX,
        `unknown field \`${key}\`, expected one of ${allowed.map((name) => `\`${name}\``).join(", ")}`,
      );
    }
  }
}

function requireString(document, key) {
  const value = document[key];
  if (typeof value !== "string") throw new RuleError(INVALID_SYNTAX, `\`${key}\` must be a string`);
  return value;
}

function requireStringList(document, key) {
  const value = document[key];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new RuleError(INVALID_SYNTAX, `\`${key}\` must be a list of strings`);
  }
  return value;
}

function requireUint(document, key) {
  const value = document[key];
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new RuleError(INVALID_SYNTAX, `\`${key}\` must be an unsigned integer`);
  }
  return value;
}

function optionalUint(document, key) {
  return document[key] === undefined || document[key] === null ? null : requireUint(document, key);
}

function toMoment(value, where) {
  const parsed = parseMoment(value);
  if (parsed === null) throw new RuleError(INVALID_SYNTAX, `bad moment \`${value}\` in \`${where}\``);
  return parsed;
}

function optionalMoment(document, key) {
  const value = document[key];
  return value === undefined || value === null ? null : toMoment(value, key);
}

/** Документ правила → внутреннее представление (моменты — секунды). */
export function ruleFromDocument(value) {
  if (!isObject(value)) throw new RuleError(INVALID_SYNTAX, "rule must be a JSON object");
  if (!("kind" in value)) throw new RuleError(INVALID_SYNTAX, "missing field `kind`");
  const kind = value.kind;
  if (typeof kind !== "string") throw new RuleError(INVALID_SYNTAX, "`kind` must be a string");
  if (!KINDS.includes(kind)) {
    throw new RuleError(
      UNSUPPORTED_KIND,
      `unknown variant \`${kind}\`, expected one of ${KINDS.map((name) => `\`${name}\``).join(", ")}`,
    );
  }

  if (kind === "cron") {
    checkFields(value, ["kind", "expr", "from", "until"]);
    if (!("expr" in value)) throw new RuleError(INVALID_SYNTAX, "missing field `expr`");
    return {
      kind,
      expr: requireString(value, "expr"),
      from: optionalMoment(value, "from"),
      until: optionalMoment(value, "until"),
    };
  }

  if (kind === "days") {
    checkFields(value, ["kind", "days", "times", "from", "until"]);
    if (!("days" in value)) throw new RuleError(INVALID_SYNTAX, "missing field `days`");
    if (!("times" in value)) throw new RuleError(INVALID_SYNTAX, "missing field `times`");
    return {
      kind,
      days: requireStringList(value, "days"),
      times: requireStringList(value, "times"),
      from: optionalMoment(value, "from"),
      until: optionalMoment(value, "until"),
    };
  }

  if (kind === "interval") {
    checkFields(value, ["kind", "every_seconds", "anchor", "count", "from", "until"]);
    if (!("every_seconds" in value)) throw new RuleError(INVALID_SYNTAX, "missing field `every_seconds`");
    if (!("anchor" in value) || value.anchor === null) {
      throw new RuleError(INVALID_SYNTAX, "missing field `anchor`");
    }
    return {
      kind,
      everySeconds: requireUint(value, "every_seconds"),
      anchor: toMoment(value.anchor, "anchor"),
      count: optionalUint(value, "count"),
      from: optionalMoment(value, "from"),
      until: optionalMoment(value, "until"),
    };
  }

  if (kind === "dates") {
    checkFields(value, ["kind", "at", "from", "until"]);
    if (!("at" in value)) throw new RuleError(INVALID_SYNTAX, "missing field `at`");
    if (!Array.isArray(value.at)) throw new RuleError(INVALID_SYNTAX, "`at` must be a list of moments");
    return {
      kind,
      at: value.at.map((item) => toMoment(item, "at")),
      from: optionalMoment(value, "from"),
      until: optionalMoment(value, "until"),
    };
  }

  checkFields(value, ["kind", "children", "from", "until"]);
  if (!("children" in value)) throw new RuleError(INVALID_SYNTAX, "missing field `children`");
  if (!Array.isArray(value.children)) {
    throw new RuleError(INVALID_SYNTAX, "`children` must be a list of rules");
  }
  return {
    kind,
    children: value.children.map((child) => ruleFromDocument(child)),
    from: optionalMoment(value, "from"),
    until: optionalMoment(value, "until"),
  };
}

function checkBounds(rule) {
  if (rule.from !== null && rule.until !== null && rule.from >= rule.until) {
    throw new RuleError(INVALID_RANGE, "from must be earlier than until");
  }
}

/** Проверка правила; бросает `RuleError`. */
export function validateRule(rule) {
  if (rule.kind === "cron") {
    parseCron(rule.expr);
    checkBounds(rule);
  } else if (rule.kind === "days") {
    parseDays(rule.days, rule.times);
    checkBounds(rule);
  } else if (rule.kind === "interval") {
    if (rule.everySeconds === 0) {
      throw new RuleError(INVALID_RANGE, "every_seconds must be greater than zero");
    }
    if (rule.count === 0) throw new RuleError(INVALID_RANGE, "count must be greater than zero");
    checkBounds(rule);
  } else if (rule.kind === "dates") {
    checkBounds(rule);
  } else {
    if (rule.children.length === 0) {
      throw new RuleError(INVALID_SYNTAX, "union must contain at least one child");
    }
    checkBounds(rule);
    for (const child of rule.children) validateRule(child);
  }
}

function intervalNext(rule, cursor) {
  const every = rule.everySeconds;
  if (every <= 0) return null;
  const step = cursor < rule.anchor ? 0 : Math.floor((cursor - rule.anchor) / every) + 1;
  if (rule.count !== null && step >= rule.count) return null;
  return rule.anchor + step * every;
}

function intervalPrev(rule, before) {
  const every = rule.everySeconds;
  if (every <= 0 || before <= rule.anchor) return null;
  const diff = before - rule.anchor;
  let step = Math.floor(diff / every);
  if (diff % every === 0) step -= 1;
  if (step < 0) return null;
  if (rule.count !== null && step >= rule.count) step = rule.count - 1;
  return rule.anchor + step * every;
}

function bounded(from, until, after, inner) {
  let cursor = after;
  if (from !== null && from > cursor) cursor = from - 1;
  const candidate = inner(cursor);
  if (candidate === null) return null;
  if (until !== null && candidate >= until) return null;
  return candidate;
}

function boundedPrev(from, until, before, inner) {
  let cursor = before;
  if (until !== null && until < cursor) cursor = until;
  const candidate = inner(cursor);
  if (candidate === null) return null;
  if (from !== null && candidate < from) return null;
  return candidate;
}

/** Ближайшее срабатывание строго после `after`. */
export function nextAfter(rule, after) {
  switch (rule.kind) {
    case "cron":
      return bounded(rule.from, rule.until, after, (cursor) => cronNext(parseCron(rule.expr), cursor));
    case "days":
      return bounded(rule.from, rule.until, after, (cursor) =>
        daysNext(parseDays(rule.days, rule.times), cursor),
      );
    case "interval":
      return bounded(rule.from, rule.until, after, (cursor) => intervalNext(rule, cursor));
    case "dates":
      return bounded(rule.from, rule.until, after, (cursor) => {
        const options = rule.at.filter((value) => value > cursor);
        return options.length ? Math.min(...options) : null;
      });
    default:
      return bounded(rule.from, rule.until, after, (cursor) => {
        let best = null;
        for (const child of rule.children) {
          const candidate = nextAfter(child, cursor);
          if (candidate !== null && (best === null || candidate < best)) best = candidate;
        }
        return best;
      });
  }
}

/** Последнее срабатывание строго до `before`. */
export function prevBefore(rule, before) {
  switch (rule.kind) {
    case "cron":
      return boundedPrev(rule.from, rule.until, before, (cursor) =>
        cronPrev(parseCron(rule.expr), cursor),
      );
    case "days":
      return boundedPrev(rule.from, rule.until, before, (cursor) =>
        daysPrev(parseDays(rule.days, rule.times), cursor),
      );
    case "interval":
      return boundedPrev(rule.from, rule.until, before, (cursor) => intervalPrev(rule, cursor));
    case "dates":
      return boundedPrev(rule.from, rule.until, before, (cursor) => {
        const options = rule.at.filter((value) => value < cursor);
        return options.length ? Math.max(...options) : null;
      });
    default:
      return boundedPrev(rule.from, rule.until, before, (cursor) => {
        let best = null;
        for (const child of rule.children) {
          const candidate = prevBefore(child, cursor);
          if (candidate !== null && (best === null || candidate > best)) best = candidate;
        }
        return best;
      });
  }
}

/** Срабатывания в [from, to) не больше `limit` штук + флаг усечения. */
export function occurrencesBetween(rule, from, to, limit) {
  const found = [];
  let cursor = from - 1;
  while (found.length < limit) {
    const value = nextAfter(rule, cursor);
    if (value === null || value >= to) return { items: found, truncated: false };
    found.push(value);
    cursor = value;
  }
  const extra = nextAfter(rule, cursor);
  return { items: found, truncated: extra !== null && extra < to };
}

export function countBetween(rule, from, to, cap) {
  const { items, truncated } = occurrencesBetween(rule, from, to, cap);
  return truncated ? null : items.length;
}

// ------------------------------------------------------------- периодичность

function declaredInterval(rule) {
  return {
    cadence: { kind: "fixed", seconds: rule.everySeconds, source: "rule_definition" },
    occurrences_checked: 0,
    deltas_seconds: [],
  };
}

function analyzeOccurrences(values) {
  if (values.length < 3) {
    return {
      cadence: { kind: "unknown", reason: "Для анализа нужны минимум три срабатывания" },
      occurrences_checked: values.length,
      deltas_seconds: [],
    };
  }
  const ordered = [...new Set(values)].sort((a, b) => a - b);
  const deltas = [];
  for (let index = 1; index < ordered.length; index += 1) {
    const seconds = ordered[index] - ordered[index - 1];
    if (seconds <= 0) {
      return {
        cadence: { kind: "unknown", reason: "Точность расписания должна быть не меньше одной секунды" },
        occurrences_checked: ordered.length,
        deltas_seconds: deltas,
      };
    }
    deltas.push(seconds);
  }
  const first = deltas[0];
  const fixed = deltas.every((delta) => delta === first);
  return {
    cadence: fixed
      ? { kind: "fixed", seconds: first, source: "observed_sample" }
      : { kind: "variable" },
    occurrences_checked: ordered.length,
    deltas_seconds: deltas,
  };
}

// ------------------------------------------------------------- операции

function ok(result) {
  return { ok: true, result };
}

function err(code, message) {
  return { ok: false, error: { code, message } };
}

function ruleFromRequest(request) {
  if (request.rule === undefined || request.rule === null) {
    throw new RuleError(INVALID_SYNTAX, "missing `rule`");
  }
  const rule = ruleFromDocument(request.rule);
  validateRule(rule);
  return rule;
}

function timeArg(request, name) {
  const value = request[name];
  if (typeof value !== "string") throw new RuleError(INVALID_SYNTAX, `\`${name}\` must be a string`);
  const parsed = parseNaive(value);
  if (parsed === null) {
    throw new RuleError(
      INVALID_SYNTAX,
      `bad \`${name}\`: \`${value}\` (waiting for YYYY-MM-DD or YYYY-MM-DDTHH:MM:SS)`,
    );
  }
  return parsed;
}

function optionalTime(request, name, fallback) {
  if (request[name] === undefined || request[name] === null) {
    if (fallback === null || fallback === undefined) {
      throw new RuleError(INVALID_SYNTAX, "`now` is required for this operation");
    }
    return fallback;
  }
  return timeArg(request, name);
}

function unsigned(request, name, fallback, maximum) {
  const value = request[name];
  const pick = typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : fallback;
  return Math.min(pick, maximum);
}

/**
 * Вычислительная операция протокола.
 *
 * @param {object} request `{op, rule?, after?, before?, from?, to?, limit?, cap?, now?}`
 * @param {number|null} now «сейчас» в секундах наивного времени (если в запросе нет `now`)
 * @returns {{ok: true, result: object} | {ok: false, error: {code: string, message: string}}}
 */
export function handle(request, now = null) {
  const safe = isObject(request) ? request : {};
  const requestNow = typeof safe.now === "string" ? parseNaive(safe.now) : null;
  const current = requestNow ?? now ?? null;
  const op = typeof safe.op === "string" ? safe.op : "";

  try {
    if (op === "validate") return ok({ errors: validateOp(safe) });
    if (op === "rule_next") {
      const rule = ruleFromRequest(safe);
      const after = optionalTime(safe, "after", current);
      const occurrence = nextAfter(rule, after);
      return ok({ occurrence: occurrence === null ? null : iso(occurrence) });
    }
    if (op === "prev") {
      const rule = ruleFromRequest(safe);
      const before = optionalTime(safe, "before", current);
      const occurrence = prevBefore(rule, before);
      return ok({ occurrence: occurrence === null ? null : iso(occurrence) });
    }
    if (op === "between") {
      const rule = ruleFromRequest(safe);
      const from = timeArg(safe, "from");
      const to = timeArg(safe, "to");
      if (from >= to) throw new RuleError(INVALID_RANGE, "`from` must be earlier than `to`");
      const limit = unsigned(safe, "limit", 100, 100_000);
      const { items, truncated } = occurrencesBetween(rule, from, to, limit);
      return ok({ occurrences: items.map(iso), truncated });
    }
    if (op === "count") {
      const rule = ruleFromRequest(safe);
      const from = timeArg(safe, "from");
      const to = timeArg(safe, "to");
      if (from >= to) throw new RuleError(INVALID_RANGE, "`from` must be earlier than `to`");
      const cap = unsigned(safe, "cap", 1_000_000, 1_000_000);
      return ok({ count: countBetween(rule, from, to, cap), cap });
    }
    if (op === "analyze") {
      const rule = ruleFromRequest(safe);
      const from = optionalTime(safe, "from", current);
      const to =
        safe.to === undefined || safe.to === null ? from + 366 * DAY : timeArg(safe, "to");
      if (from >= to) throw new RuleError(INVALID_RANGE, "`from` must be earlier than `to`");
      const limit = unsigned(safe, "limit", 1000, 100_000);
      const { items, truncated } = occurrencesBetween(rule, from, to, limit);
      const analysis =
        rule.kind === "interval" ? declaredInterval(rule) : analyzeOccurrences(items);
      analysis.truncated = truncated;
      return ok(analysis);
    }
  } catch (error) {
    if (error instanceof RuleError) return err(error.code, error.message);
    throw error;
  }
  return err(UNSUPPORTED_OP, `unknown op \`${op}\``);
}

function validateOp(request) {
  if (request.rule === undefined || request.rule === null) {
    return [{ code: INVALID_SYNTAX, path: "", message: "missing `rule`" }];
  }
  try {
    const rule = ruleFromDocument(request.rule);
    validateRule(rule);
  } catch (error) {
    if (error instanceof RuleError) {
      return [{ code: error.code, path: "", message: error.message }];
    }
    throw error;
  }
  return [];
}
