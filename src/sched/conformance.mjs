// Прогон эталонных ответов из sched-spec (ручные векторы + золотой корпус)
// через нативное JS-ядро.
//
// Запуск:
//   node src/sched/conformance.mjs [путь к sched-spec]
//
// Спека ищется в SCHED_SPEC_DIR, затем в соседнем каталоге ../sched-spec.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { handle } from "./core.js";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "../..");

function findSpecDir() {
  const candidates = [];
  if (process.argv[2]) candidates.push(process.argv[2]);
  if (process.env.SCHED_SPEC_DIR) candidates.push(process.env.SCHED_SPEC_DIR);
  candidates.push(join(repoRoot, "../sched-spec"));
  candidates.push(join(process.cwd(), "sched-spec"));
  for (const candidate of candidates) {
    if (existsSync(join(candidate, "vectors")) && existsSync(join(candidate, "golden"))) {
      return candidate;
    }
  }
  throw new Error(
    "не найден sched-spec (ожидается каталог с vectors/ и golden/): " +
      "задайте SCHED_SPEC_DIR или положите репозиторий рядом",
  );
}

/** Убирает из ответа то, что не является контрактом: тексты ошибок. */
function normalize(response) {
  if (response.ok !== true) {
    return { ok: false, error: { code: response.error?.code ?? "" } };
  }
  const result = { ...(response.result ?? {}) };
  if (Array.isArray(result.errors)) {
    result.errors = result.errors.map((item) => (typeof item === "object" ? item.code : item));
  }
  if (result.cadence && result.cadence.kind === "unknown") {
    result.cadence = { kind: "unknown" };
  }
  return { ok: true, result };
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (typeof a !== "object") return false;
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.length !== keysB.length || keysA.some((key, index) => key !== keysB[index])) {
    return false;
  }
  return keysA.every((key) => deepEqual(a[key], b[key]));
}

/** Частичное сравнение векторов: объекты — по присутствующим ключам. */
function assertSubset(actual, expected, path) {
  if (expected !== null && typeof expected === "object" && !Array.isArray(expected)) {
    if (actual === null || typeof actual !== "object" || Array.isArray(actual)) {
      throw new Error(`${path}: ожидался объект, получено ${JSON.stringify(actual)}`);
    }
    for (const [key, value] of Object.entries(expected)) {
      if (!(key in actual)) throw new Error(`${path}.${key}: ключа нет в ответе`);
      assertSubset(actual[key], value, `${path}.${key}`);
    }
    return;
  }
  if (!deepEqual(actual, expected)) {
    throw new Error(
      `${path}: ожидалось ${JSON.stringify(expected)}, получено ${JSON.stringify(actual)}`,
    );
  }
}

function runVector(vector) {
  const request = { ...vector.request };
  if (vector.now !== undefined && request.now === undefined) request.now = vector.now;
  const response = handle(request, null);
  const expect = vector.expect;
  const expectOk = expect.ok ?? true;

  if ((response.ok === true) !== expectOk) {
    throw new Error(`ok: ожидалось ${expectOk}, получено ${JSON.stringify(response)}`);
  }
  if (!expectOk) {
    const expectedCode = expect.error?.code ?? "";
    const actualCode = response.error?.code ?? "";
    if (expectedCode !== actualCode) {
      throw new Error(`error.code: ожидалось \`${expectedCode}\`, получено \`${actualCode}\``);
    }
    return;
  }
  const result = response.result ?? {};
  if (expect.error_codes !== undefined) {
    const actualCodes = (result.errors ?? []).map((item) => item.code);
    if (!deepEqual(actualCodes, expect.error_codes)) {
      throw new Error(
        `error_codes: ожидалось ${JSON.stringify(expect.error_codes)}, ` +
          `получено ${JSON.stringify(actualCodes)}`,
      );
    }
    return;
  }
  if (expect.result !== undefined) assertSubset(result, expect.result, "result");
}

function runGolden(caseLine) {
  const testCase = JSON.parse(caseLine);
  const actual = normalize(handle(testCase.request, null));
  const expected = normalize(testCase.expect);
  if (!deepEqual(actual, expected)) {
    throw new Error(
      "ответ не совпал:\n" +
        `  запрос:    ${JSON.stringify(testCase.request)}\n` +
        `  ожидалось: ${JSON.stringify(expected)}\n` +
        `  получено:  ${JSON.stringify(actual)}`,
    );
  }
}

const specDir = findSpecDir();
const failures = [];

let vectorTotal = 0;
for (const file of readdirSync(join(specDir, "vectors")).filter((name) => name.endsWith(".json")).sort()) {
  const vectors = JSON.parse(readFileSync(join(specDir, "vectors", file), "utf-8"));
  for (const vector of vectors) {
    // `core_only` — вектор про ядро без часов: у нас часы есть
    if (vector.core_only) continue;
    vectorTotal += 1;
    try {
      runVector(vector);
    } catch (error) {
      failures.push(`${file} / ${vector.name ?? "?"}: ${error.message}`);
    }
  }
}

let goldenTotal = 0;
const goldenLines = readFileSync(join(specDir, "golden", "cases.jsonl"), "utf-8")
  .split("\n")
  .filter((line) => line.trim().length > 0);
for (const line of goldenLines) {
  goldenTotal += 1;
  try {
    runGolden(line);
  } catch (error) {
    failures.push(`золотой кейс ${goldenTotal}: ${error.message}`);
    if (failures.length >= 5) break;
  }
}

if (failures.length > 0) {
  console.error(`js: провалено ${failures.length}:`);
  for (const failure of failures) console.error(`  ${failure}`);
  process.exit(1);
}
if (vectorTotal < 80 || goldenTotal < 1000) {
  console.error(`js: слишком мало проверок: векторов ${vectorTotal}, золотых ${goldenTotal}`);
  process.exit(1);
}
console.log(`js: OK, векторов ${vectorTotal}, золотых кейсов ${goldenTotal}`);
