<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { ru } from "date-fns/locale";
import { VueDatePicker } from "vue-datepicker";
import { occurrencesBetween } from "../sched/engine";

const props = defineProps({
    rule: { type: Object, default: null },
});

const selectedDate = ref(new Date());
const viewAnchor = ref(new Date());
const viewRange = ref({ from: null, to: null });
const occurrences = ref(new Map());

function ymd(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function updateViewRange(anchor) {
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);

    const startOffset = (first.getDay() + 6) % 7;
    const gridStart = new Date(first);
    gridStart.setDate(first.getDate() - startOffset);
    gridStart.setHours(0, 0, 0, 0);

    const endOffset = 7 - ((last.getDay() + 6) % 7) - 1;
    const gridEnd = new Date(last);
    gridEnd.setDate(last.getDate() + endOffset);
    gridEnd.setHours(23, 59, 59, 999);

    viewRange.value = { from: gridStart, to: gridEnd };
}

function computeOccurrences() {
    const { from, to } = viewRange.value;
    if (!props.rule || !from || !to) {
        occurrences.value = new Map();
        return;
    }
    const map = new Map();
    for (const date of occurrencesBetween(props.rule, from, to)) {
        const key = ymd(date);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(date);
    }
    occurrences.value = map;
}

function onMonthYearChange({ month, year }) {
    viewAnchor.value = new Date(year, month, 1);
    updateViewRange(viewAnchor.value);
}

function isHit(date) {
    return occurrences.value.has(ymd(date));
}

const selectedDayRuns = computed(() => {
    if (!selectedDate.value) return [];
    return occurrences.value.get(ymd(selectedDate.value)) ?? [];
});

function formatTime(date) {
    const pad = (value) => String(value).padStart(2, "0");
    const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
    return date.getSeconds() ? `${time}:${pad(date.getSeconds())}` : time;
}

watch(viewRange, computeOccurrences, { immediate: true });
watch(() => props.rule, computeOccurrences, { deep: true });
onMounted(() => updateViewRange(viewAnchor.value));
</script>

<template>
    <div class="sched-calendar">
        <VueDatePicker
            v-model="selectedDate"
            inline
            auto-apply
            :enable-time-picker="false"
            :locale="ru"
            @update-month-year="onMonthYearChange"
        >
            <template #day="{ date }">
                <div
                    class="sched-calendar__day"
                    :class="{ 'sched-calendar__day--hit': isHit(date) }"
                >
                    {{ date.getDate() }}
                    <span v-if="isHit(date)" class="sched-calendar__dot" />
                </div>
            </template>
        </VueDatePicker>

        <div v-if="selectedDate && selectedDayRuns.length" class="sched-calendar__runs">
            <div class="sched-calendar__runs-title">{{ ymd(selectedDate) }}:</div>
            <div class="sched-calendar__runs-list">
                <span
                    v-for="date in selectedDayRuns"
                    :key="date.getTime()"
                    class="sched-calendar__runs-item"
                >
                    {{ formatTime(date) }}
                </span>
            </div>
        </div>
    </div>
</template>

<style scoped>
.sched-calendar {
    max-width: 320px;
}

.sched-calendar__day {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
}

.sched-calendar__dot {
    position: absolute;
    bottom: 1px;
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: var(--success, #2f9e44);
}

.sched-calendar__runs {
    margin-top: 12px;
    padding: 10px 12px;
    background: color-mix(in srgb, currentColor 6%, transparent);
    border-radius: 6px;
    font-size: 13px;
    max-height: 60px;
    overflow-y: auto;
}

.sched-calendar__runs-title {
    color: var(--text-secondary, color-mix(in srgb, currentColor 70%, transparent));
    margin-bottom: 6px;
}

.sched-calendar__runs-list {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}

.sched-calendar__runs-item {
    padding: 2px 8px;
    background: var(--bg-surface, Canvas);
    border: 1px solid var(--border-soft, color-mix(in srgb, currentColor 20%, transparent));
    border-radius: 12px;
    color: var(--text-primary, CanvasText);
}

.sched-calendar :deep(.dp--theme-light) {
    --dp-background-color: var(--bg-surface, Canvas);
    --dp-text-color: var(--text-primary, CanvasText);
    --dp-primary-color: var(--accent, AccentColor);
    --dp-primary-text-color: var(--accent-contrast, AccentColorText);
    --dp-hover-color: var(--bg-hover, color-mix(in srgb, CanvasText 8%, Canvas));
    --dp-hover-text-color: var(--text-primary, CanvasText);
    --dp-border-color: var(--divider, color-mix(in srgb, CanvasText 20%, transparent));
    --dp-menu-border-color: var(--divider, color-mix(in srgb, CanvasText 20%, transparent));
    --dp-secondary-color: var(--text-secondary, color-mix(in srgb, CanvasText 70%, transparent));
    --dp-disabled-color: var(--text-muted, color-mix(in srgb, CanvasText 50%, transparent));
    --dp-highlight-color: var(--accent, AccentColor);
}
</style>
