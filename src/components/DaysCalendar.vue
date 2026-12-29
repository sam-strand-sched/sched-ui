<script setup>
import { computed, ref } from "vue";

// Календарь-пикер: клик по дню включает/выключает дату в modelValue.
const props = defineProps({ modelValue: { type: Array, required: true } });
const emit = defineEmits(["update:modelValue"]);

const WEEKDAY_LABELS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

const today = new Date();
const view = ref({ year: today.getFullYear(), month: today.getMonth() });

function pad(value) {
  return String(value).padStart(2, "0");
}

function iso(year, month, day) {
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

const cells = computed(() => {
  const { year, month } = view.value;
  const firstDay = new Date(year, month, 1);
  const offset = (firstDay.getDay() + 6) % 7; // Пн — первый столбец
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const result = [];
  for (let i = 0; i < offset; i++) result.push(null);
  for (let day = 1; day <= daysInMonth; day++) result.push(iso(year, month, day));
  return result;
});

const monthLabel = computed(() =>
  new Date(view.value.year, view.value.month, 1).toLocaleDateString("ru-RU", {
    month: "long",
    year: "numeric",
  }),
);

function isSelected(date) {
  return date !== null && props.modelValue.includes(date);
}

function toggle(date) {
  if (date === null) return;
  const next = isSelected(date)
    ? props.modelValue.filter((item) => item !== date)
    : [...props.modelValue, date].sort();
  emit("update:modelValue", next);
}

function shiftMonth(delta) {
  const date = new Date(view.value.year, view.value.month + delta, 1);
  view.value = { year: date.getFullYear(), month: date.getMonth() };
}
</script>

<template>
  <div class="calendar">
    <div class="calendar__head">
      <button type="button" @click="shiftMonth(-1)">←</button>
      <strong>{{ monthLabel }}</strong>
      <button type="button" @click="shiftMonth(1)">→</button>
    </div>
    <div class="calendar__grid">
      <div v-for="label in WEEKDAY_LABELS" :key="label" class="calendar__weekday">
        {{ label }}
      </div>
      <button
        v-for="(cell, index) in cells"
        :key="index"
        type="button"
        class="calendar__day"
        :class="{ 'calendar__day--selected': isSelected(cell), 'calendar__day--empty': cell === null }"
        :disabled="cell === null"
        @click="toggle(cell)"
      >
        {{ cell === null ? "" : Number(cell.slice(8)) }}
      </button>
    </div>
  </div>
</template>
