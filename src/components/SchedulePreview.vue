<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { addDays, api, localNow } from "../sched/engine";

// Предпросмотр считает ядро (sched/core.js): ошибки, периодичность, срабатывания.
const props = defineProps({ rule: { type: Object, required: true } });

const errors = ref([]);
const failure = ref(null);
const cadence = ref(null);
const occurrences = ref([]);
const truncated = ref(false);
const count = ref(null);

const HORIZON_DAYS = 30;
const ANALYSIS_DAYS = 90;
const LIMIT = 200;

function formatSeconds(seconds) {
  const parts = [];
  let rest = seconds;
  for (const [label, size] of [["д", 86_400], ["ч", 3600], ["м", 60], ["с", 1]]) {
    const value = Math.floor(rest / size);
    if (value) parts.push(`${value}${label}`);
    rest %= size;
  }
  return parts.join(" ") || "0с";
}

const cadenceText = computed(() => {
  const analysis = cadence.value;
  if (!analysis) return "";
  const cadenceKind = analysis.cadence;
  if (cadenceKind.kind === "fixed") {
    const source =
      cadenceKind.source === "rule_definition" ? "по определению правила" : "по выборке";
    return `Фиксированный интервал: каждые ${formatSeconds(cadenceKind.seconds)} (${source})`;
  }
  if (cadenceKind.kind === "variable") {
    return "Переменный интервал";
  }
  return `Неизвестно${cadenceKind.reason ? `: ${cadenceKind.reason}` : ""}`;
});

const cadenceClass = computed(() => {
  const kind = cadence.value?.cadence?.kind;
  if (kind === "fixed") return "badge badge--fixed";
  if (kind === "variable") return "badge badge--variable";
  return "badge";
});

function refresh() {
  try {
    errors.value = api.validate(props.rule);
    failure.value = null;
    if (errors.value.length) {
      cadence.value = null;
      occurrences.value = [];
      truncated.value = false;
      count.value = null;
      return;
    }

    const from = localNow();
    const to = addDays(from, HORIZON_DAYS);
    const result = api.between(props.rule, from, to, LIMIT);
    occurrences.value = result.occurrences;
    truncated.value = result.truncated;
    count.value = api.count(props.rule, from, to);
    cadence.value = api.analyze(props.rule, from, addDays(from, ANALYSIS_DAYS));
  } catch (error) {
    failure.value = `${error.code ?? "error"}: ${error.message}`;
    errors.value = [];
    cadence.value = null;
    occurrences.value = [];
  }
}

watch(() => props.rule, refresh, { deep: true });
onMounted(refresh);
</script>

<template>
  <section class="panel">
    <h2>Предпросмотр</h2>

    <ul v-if="errors.length" class="errors">
      <li v-for="(error, index) in errors" :key="index">
        <code>{{ error.code }}</code>
        {{ error.message }}
      </li>
    </ul>

    <p v-if="failure" class="error">{{ failure }}</p>

    <template v-if="!errors.length && !failure">
      <p>
        <span :class="cadenceClass">{{ cadenceText }}</span>
      </p>
      <p>
        Срабатываний за {{ HORIZON_DAYS }} дн.:
        <strong>{{ count === null ? `больше ${LIMIT}` : count }}</strong>
      </p>

      <ol v-if="occurrences.length" class="occurrences">
        <li v-for="occurrence in occurrences" :key="occurrence">
          {{ occurrence.replace("T", " ") }}
        </li>
      </ol>
      <p v-if="truncated" class="hint">
        Показаны первые {{ LIMIT }} срабатываний.
      </p>
      <p v-if="!occurrences.length" class="hint">
        В ближайшие {{ HORIZON_DAYS }} дней срабатываний нет.
      </p>
    </template>
  </section>
</template>
