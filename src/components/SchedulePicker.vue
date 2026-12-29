<script setup>
import { computed, ref, watch } from "vue";
import { ru } from "date-fns/locale";
import { VueDatePicker } from "vue-datepicker";

// Собирает документ правила из понятных полей. Сам ничего не вычисляет —
// только формирует JSON; корректность и срабатывания считает ядро (sched/core.js).
const props = defineProps({ modelValue: { type: Object, required: true } });
const emit = defineEmits(["update:modelValue"]);

const MODES = [
  { value: "daily", label: "Каждый день" },
  { value: "weekdays", label: "По дням недели" },
  { value: "monthday", label: "Каждое N-е число" },
  { value: "hours", label: "Каждый N-й час" },
  { value: "days", label: "Дни в календаре" },
  { value: "custom", label: "Своё выражение" },
];

const WEEKDAYS = [
  { value: "mon", label: "Пн" },
  { value: "tue", label: "Вт" },
  { value: "wed", label: "Ср" },
  { value: "thu", label: "Чт" },
  { value: "fri", label: "Пт" },
  { value: "sat", label: "Сб" },
  { value: "sun", label: "Вс" },
];

const mode = ref("weekdays");
const time = ref("09:00");
const minuteOfHour = ref(0);
const everyHours = ref(2);
const monthDay = ref(1);
const weekdays = ref(["mon", "tue", "wed", "thu", "fri"]);
const pickedDates = ref([]);
const pickedTimesText = ref("09:00");
const customExpr = ref("0 9 * * mon-fri");
const fromDate = ref("");
const untilDate = ref("");

/** Date (из датапикера) → локальная дата "YYYY-MM-DD". */
function isoDate(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Выбранные в датапикере дни → отсортированные строки "YYYY-MM-DD". */
const pickedDays = computed(() =>
  (Array.isArray(pickedDates.value) ? pickedDates.value : [])
    .map((value) => (value instanceof Date ? isoDate(value) : isoDate(new Date(value))))
    .sort(),
);

/** "HH:MM" → [часы, минуты] */
function splitTime(value) {
  const [hours, minutes] = value.split(":").map(Number);
  return [Number.isFinite(hours) ? hours : 0, Number.isFinite(minutes) ? minutes : 0];
}

/** Список дат → компактные диапазоны "YYYY-MM-DD..YYYY-MM-DD". */
function mergeDays(dates) {
  const sorted = [...new Set(dates)].sort();
  const result = [];
  let start = null;
  let previous = null;
  for (const date of sorted) {
    if (previous !== null && dayDiff(previous, date) === 1) {
      previous = date;
      continue;
    }
    if (start !== null) result.push(start === previous ? start : `${start}..${previous}`);
    start = date;
    previous = date;
  }
  if (start !== null) result.push(start === previous ? start : `${start}..${previous}`);
  return result;
}

function dayDiff(left, right) {
  const ms = new Date(`${right}T00:00:00`) - new Date(`${left}T00:00:00`);
  return Math.round(ms / 86_400_000);
}

const rule = computed(() => {
  const [hours, minutes] = splitTime(time.value);
  let document;

  switch (mode.value) {
    case "daily":
      document = { kind: "cron", expr: `${minutes} ${hours} * * *` };
      break;
    case "weekdays": {
      const days = weekdays.value.length ? weekdays.value.join(",") : "*";
      document = { kind: "cron", expr: `${minutes} ${hours} * * ${days}` };
      break;
    }
    case "monthday":
      document = { kind: "cron", expr: `${minutes} ${hours} ${monthDay.value} * *` };
      break;
    case "hours":
      document = { kind: "cron", expr: `${minuteOfHour.value} */${everyHours.value} * * *` };
      break;
    case "days":
      document = {
        kind: "days",
        days: mergeDays(pickedDays.value),
        times: [...new Set(
          pickedTimesText.value
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean),
        )].sort(),
      };
      break;
    default:
      document = { kind: "cron", expr: customExpr.value };
  }

  if (fromDate.value) document.from = `${fromDate.value}T00:00:00`;
  if (untilDate.value) document.until = `${untilDate.value}T00:00:00`;
  return document;
});

watch(
  rule,
  (value) => emit("update:modelValue", value),
  { immediate: true, deep: true },
);

function toggleWeekday(value) {
  weekdays.value = weekdays.value.includes(value)
    ? weekdays.value.filter((item) => item !== value)
    : [...weekdays.value, value];
}
</script>

<template>
  <section class="panel">
    <h2>Правило</h2>

    <div class="modes">
      <label v-for="item in MODES" :key="item.value" class="modes__item">
        <input v-model="mode" type="radio" :value="item.value" />
        <span>{{ item.label }}</span>
      </label>
    </div>

    <div class="fields">
      <template v-if="mode === 'daily' || mode === 'weekdays' || mode === 'monthday'">
        <label>
          Время
          <input v-model="time" type="time" />
        </label>
      </template>

      <template v-if="mode === 'weekdays'">
        <div class="weekdays">
          <button
            v-for="day in WEEKDAYS"
            :key="day.value"
            type="button"
            class="chip"
            :class="{ 'chip--on': weekdays.includes(day.value) }"
            @click="toggleWeekday(day.value)"
          >
            {{ day.label }}
          </button>
        </div>
      </template>

      <template v-if="mode === 'monthday'">
        <label>
          Число месяца
          <input v-model.number="monthDay" type="number" min="1" max="31" />
        </label>
      </template>

      <template v-if="mode === 'hours'">
        <label>
          Каждые N часов
          <input v-model.number="everyHours" type="number" min="1" max="23" />
        </label>
        <label>
          Минута
          <input v-model.number="minuteOfHour" type="number" min="0" max="59" />
        </label>
      </template>

      <template v-if="mode === 'days'">
        <VueDatePicker
          v-model="pickedDates"
          :multi-dates="true"
          :inline="true"
          :auto-apply="true"
          :enable-time-picker="false"
          :locale="ru"
        />
        <label>
          Времена суток (через запятую)
          <input v-model="pickedTimesText" type="text" placeholder="09:00, 18:00" />
        </label>
      </template>

      <template v-if="mode === 'custom'">
        <label>
          Cron-выражение (5 полей)
          <input v-model="customExpr" type="text" class="mono" />
        </label>
      </template>

      <label>
        С даты (включительно)
        <input v-model="fromDate" type="date" />
      </label>
      <label>
        По дату (не включительно)
        <input v-model="untilDate" type="date" />
      </label>
    </div>
  </section>
</template>
