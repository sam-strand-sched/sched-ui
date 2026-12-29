<script setup>
import { onMounted, ref } from "vue";
import SchedulePicker from "./components/SchedulePicker.vue";
import SchedulePreview from "./components/SchedulePreview.vue";
import { initEngine } from "./sched/engine";

const ready = ref(false);
const engineError = ref(null);
const rule = ref({ kind: "cron", expr: "0 9 * * mon-fri" });

onMounted(async () => {
  try {
    await initEngine();
    ready.value = true;
  } catch (error) {
    engineError.value = error.message;
  }
});
</script>

<template>
  <main class="app">
    <h1>Планировщик расписаний <small>sched</small></h1>

    <p v-if="engineError" class="error">
      Не удалось загрузить ядро: {{ engineError }}.
      Соберите его: <code>npm run wasm</code>.
    </p>

    <template v-else-if="ready">
      <SchedulePicker v-model="rule" />
      <SchedulePreview :rule="rule" />
      <section class="panel">
        <h2>Документ правила</h2>
        <pre class="mono">{{ JSON.stringify(rule, null, 2) }}</pre>
      </section>
    </template>

    <p v-else class="hint">Загружаю движок…</p>
  </main>
</template>
