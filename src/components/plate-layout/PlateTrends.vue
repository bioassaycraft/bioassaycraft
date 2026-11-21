<script setup>
import { computed } from "vue";
import { mean } from "../../lib/ci/statistics.ts";
import { rows, columns } from "../../lib/statistics/plate-layout.js";
import { formatNumber } from "./PlateAnovaTable.vue";

const props = defineProps({
  values: { type: Array, required: true },
  copy: { type: Object, required: true },
  residual: Boolean,
});
const panels = computed(() => {
  const extent = Math.max(0, ...props.values.filter(Number.isFinite).map(Math.abs)) || 1;
  return [rows, columns].map((labels, axis) => {
    const points = labels.map((label, i) => {
      const data = props.values.filter(
        (y, j) => Number.isFinite(y) && (axis ? j % 12 : Math.floor(j / 12)) === i,
      );
      return {
        label,
        x: 22 + i * (356 / (labels.length - 1)),
        value: data.length ? mean(data.map((y) => y / extent)) : null,
      };
    });
    const observed = points.map(({ value }) => value).filter((value) => value !== null);
    const min = Math.min(...observed);
    const max = Math.max(...observed);
    for (const point of points) {
      point.actual = point.value === null ? null : point.value * extent;
      point.y = max === min ? 47 : 80 - (66 * (point.value - min)) / (max - min);
    }
    return {
      points,
      min: min * extent,
      max: max * extent,
      name: props.copy[axis ? "column" : "row"],
    };
  });
});
</script>

<template>
  <details>
    <summary>{{ copy.trends }}</summary>
    <p>{{ residual ? copy.residualTrend : copy.rawTrend }}</p>
    <div class="trend-panels">
      <div v-for="panel in panels" :key="panel.name" class="trend-panel">
        <strong>{{ panel.name }}</strong>
        <span v-if="Number.isFinite(panel.min)">{{ formatNumber(panel.min) }} → {{ formatNumber(panel.max) }}</span>
        <svg
          v-if="Number.isFinite(panel.min)"
          viewBox="0 0 400 108"
          role="img"
          :aria-label="
            panel.name +
              ' · ' +
              panel.points
                .map((p) => p.label + ' ' + formatNumber(p.value === null ? null : p.actual))
                .join(', ')
          "
        >
          <path d="M 22 87 H 378" class="axis" />
          <template v-for="(point, i) in panel.points" :key="point.label">
            <line
              v-if="i && point.value !== null && panel.points[i - 1].value !== null"
              :x1="panel.points[i - 1].x"
              :y1="panel.points[i - 1].y"
              :x2="point.x"
              :y2="point.y"
            />
            <circle v-if="point.value !== null" :cx="point.x" :cy="point.y" r="3.5">
              <title>{{ point.label }} · {{ formatNumber(point.actual) }}</title>
            </circle>
            <text :x="point.x" y="104" text-anchor="middle">{{ point.label }}</text>
          </template>
        </svg>
        <p v-else>{{ copy.noData }}</p>
      </div>
    </div>
  </details>
</template>

<style scoped>
details {
  display: grid;
}
summary {
  cursor: pointer;
  font-weight: 600;
}
p {
  margin: 0.5rem 0;
}
.trend-panels {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(270px, 100%), 1fr));
  gap: 16px;
}
.trend-panel {
  padding: 12px;
  border: 1px solid var(--bc-border-subtle);
  border-radius: 8px;
}
span {
  float: right;
  font-variant-numeric: tabular-nums;
}
svg {
  display: block;
  width: 100%;
}
line {
  stroke: var(--bc-accent);
  stroke-width: 1.5;
}
circle {
  fill: var(--bc-accent);
}
text {
  fill: var(--bc-text-secondary);
  font-size: 11px;
}
.axis {
  stroke: var(--bc-border-subtle);
}
</style>
