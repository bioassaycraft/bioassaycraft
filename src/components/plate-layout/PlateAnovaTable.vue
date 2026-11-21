<script setup>
defineProps({
  result: { type: Object, required: true },
  copy: { type: Object, required: true },
  interactive: Boolean,
});
defineEmits(["source"]);
</script>

<script>
export function formatNumber(value) {
  if (value == null || Number.isNaN(value)) return "—";
  return Number.isFinite(value) ? String(Number(value.toPrecision(6))) : "∞";
}
</script>

<template>
  <p v-if="result.error" role="status">{{ copy[result.error] }}</p>
  <template v-else>
    <div class="anova-scroll">
      <table class="anova-table" :aria-label="copy.anova">
        <thead>
          <tr>
            <th scope="col">{{ copy.source }}</th>
            <th v-for="column in ['DF', 'SS', 'MS', 'F', 'p-value']" :key="column" scope="col">
              {{ column }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in result.anova" :key="row.key">
            <th scope="row">
              <button
                v-if="interactive && row.key !== 'total'"
                type="button"
                class="source-button"
                @click="$emit('source', row.key)"
              >
                {{ copy[row.key] }}
              </button>
              <span v-else>{{ copy[row.key] }}</span>
            </th>
            <td v-for="key in ['df', 'ss', 'ms', 'f', 'p']" :key="key">
              {{ formatNumber(row[key]) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="result.zeroResidual" role="status">{{ copy.zeroResidual }}</p>
    <p v-else-if="!result.inference">{{ copy.inferenceOff }}</p>
  </template>
</template>

<style scoped>
.anova-scroll {
  overflow-x: auto;
}
.anova-table {
  width: 100%;
  border-collapse: collapse;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
th,
td {
  padding: 0.5rem 0.65rem;
  border-bottom: 1px solid var(--bc-border-subtle);
  text-align: right;
}
th:first-child {
  text-align: left;
}
.source-button {
  color: var(--bc-accent);
  font: inherit;
  text-decoration: underline;
  border: 0;
  background: none;
  padding: 0;
  cursor: pointer;
}
</style>
