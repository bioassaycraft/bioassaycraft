<script setup>
import { computed } from "vue";
import { columns, rows, rectangle, wells } from "../../lib/statistics/plate-layout.js";

const props = defineProps({
  layout: { type: Object, required: true },
  values: { type: Array, default: () => [] },
  layer: { type: String, default: "treatment" },
  selection: { type: Array, default: () => [] },
  highlight: { type: String, default: "" },
  copy: { type: Object, required: true },
  preview: Boolean,
});
const emit = defineEmits(["select"]);
const min = computed(() => Math.min(...props.values.filter(Number.isFinite)));
const max = computed(() => Math.max(...props.values.filter(Number.isFinite)));
const range = computed(() => Math.max(Math.abs(min.value), Math.abs(max.value)));
const blockIds = computed(() => [
  ...new Set(props.layout.mapping.map(({ block }) => block).filter(Boolean)),
]);
const selected = computed(() => new Set(props.selection));
const showHeat = computed(() => ["response", "residual"].includes(props.layer));
let anchor = null;
let drag = null;

function label(well, index) {
  return [
    wells[index],
    props.layout.treatments[well.treatment] !== well.treatment &&
      props.layout.treatments[well.treatment],
    well.treatment,
    well.replicate && "R" + well.replicate,
    well.block,
    Number.isFinite(props.values[index]) &&
      props.copy[props.layer === "residual" ? "residual" : "response"] + " " + props.values[index],
    well.excluded && props.copy.excluded,
    well.locked && props.copy.locked,
  ]
    .filter(Boolean)
    .join(" · ");
}
function visible(well, index) {
  if (showHeat.value)
    return Number.isFinite(props.values[index]) ? Number(props.values[index].toPrecision(3)) : "·";
  if (props.layer === "block") return well.block ?? "·";
  if (props.layer === "replicate") return well.replicate === null ? "·" : "R" + well.replicate;
  return well.treatment ?? "·";
}
function wellStyle(well, index) {
  const value = props.values[index];
  if (showHeat.value && Number.isFinite(value)) {
    const scaled = range.value ? value / range.value : 0;
    const span = range.value ? max.value / range.value - min.value / range.value : 0;
    const t =
      props.layer === "residual"
        ? Math.abs(scaled)
        : span
          ? (scaled - min.value / range.value) / span
          : 0.5;
    const color =
      props.layer === "residual" && value < 0 ? "var(--plate-negative)" : "var(--bc-accent)";
    return {
      background: "color-mix(in srgb, " + color + " " + (8 + t * 40) + "%, var(--bc-bg-surface))",
    };
  }
  if (well.block && (props.layer === "block" || props.preview)) {
    const colors = ["var(--bc-accent)", "var(--plate-negative)", "var(--bc-text-secondary)"];
    return {
      background:
        "color-mix(in srgb, " +
        colors[blockIds.value.indexOf(well.block) % colors.length] +
        " 21%, var(--bc-bg-surface))",
    };
  }
  return undefined;
}
function select(index, event) {
  const toggle = event.metaKey || event.ctrlKey;
  if (event.shiftKey && anchor !== null) {
    emit("select", rectangle(anchor, index));
  } else {
    anchor = index;
    emit(
      "select",
      toggle
        ? selected.value.has(index)
          ? props.selection.filter((i) => i !== index)
          : [...props.selection, index]
        : [index],
    );
  }
}
function start(event, index) {
  if (
    event.button !== 0 ||
    event.pointerType === "touch" ||
    event.shiftKey ||
    event.metaKey ||
    event.ctrlKey
  )
    return;
  drag = { index, pointer: event.pointerId, moved: false };
}
function enter(event, index) {
  if (
    !drag ||
    drag.pointer !== event.pointerId ||
    !(event.buttons & 1) ||
    (!drag.moved && index === drag.index)
  )
    return;
  drag.moved = true;
  emit("select", rectangle(drag.index, index));
}
function finish(event) {
  if (drag?.pointer !== event.pointerId) return;
  const completed = drag;
  if (completed.moved) {
    anchor = completed.index;
    setTimeout(() => {
      if (drag === completed) drag = null;
    }, 0);
  } else drag = null;
}
function click(event, index) {
  if (drag?.moved) return;
  select(index, event);
}
function header(indices, event) {
  anchor = indices[0];
  emit(
    "select",
    event.ctrlKey || event.metaKey ? [...new Set([...props.selection, ...indices])] : indices,
  );
}
</script>

<template>
  <div v-if="preview" class="plate-mini" aria-hidden="true">
    <span
      v-for="(well, index) in layout.mapping"
      :key="wells[index]"
      :class="{ assigned: well.treatment && !well.excluded }"
      :style="!well.excluded && wellStyle(well, index)"
    ></span>
  </div>
  <div
    v-else
    class="plate-scroll"
    @pointerup="finish"
    @pointercancel="drag = null"
    @pointerleave="drag = null"
  >
    <div class="plate-grid">
      <span aria-hidden="true"></span>
      <button
        v-for="(column, c) in columns"
        :key="column"
        type="button"
        class="grid-heading"
        :aria-label="copy.column + ' ' + column"
        @click="
          header(
            rows.map((_, r) => r * 12 + c),
            $event,
          )
        "
      >
        {{ column }}
      </button>
      <template v-for="(row, r) in rows" :key="row">
        <button
          type="button"
          class="grid-heading"
          :aria-label="copy.row + ' ' + row"
          @click="
            header(
              columns.map((_, c) => r * 12 + c),
              $event,
            )
          "
        >
          {{ row }}
        </button>
        <button
          v-for="(_, c) in columns"
          :key="wells[r * 12 + c]"
          type="button"
          class="grid-well"
          :class="{
            assigned: layout.mapping[r * 12 + c].treatment,
            excluded: layout.mapping[r * 12 + c].excluded,
            highlighted: highlight && highlight === layout.mapping[r * 12 + c].treatment,
            locked: layout.mapping[r * 12 + c].locked,
          }"
          :style="wellStyle(layout.mapping[r * 12 + c], r * 12 + c)"
          :title="label(layout.mapping[r * 12 + c], r * 12 + c)"
          :aria-label="label(layout.mapping[r * 12 + c], r * 12 + c)"
          :aria-pressed="selected.has(r * 12 + c)"
          @pointerdown="start($event, r * 12 + c)"
          @pointerenter="enter($event, r * 12 + c)"
          @click="click($event, r * 12 + c)"
        >
          {{ visible(layout.mapping[r * 12 + c], r * 12 + c) }}
        </button>
      </template>
    </div>
    <div v-if="showHeat && Number.isFinite(min)" class="heat-key">
      <span>{{ Number((layer === "residual" ? -range : min).toPrecision(3)) }}</span>
      <span
        class="heat-ramp"
        :class="{ diverging: layer === 'residual' }"
        aria-hidden="true"
      ></span>
      <span v-if="layer === 'residual'" class="heat-zero">0</span>
      <span>{{ Number((layer === "residual" ? range : max).toPrecision(3)) }}</span>
    </div>
  </div>
</template>

<style scoped>
.plate-scroll,
.plate-mini {
  --plate-negative: #cc7752;
}
.plate-scroll {
  overflow-x: auto;
  padding: 4px;
}
.plate-grid {
  display: grid;
  grid-template-columns: 30px repeat(12, minmax(38px, 1fr));
  gap: 4px;
  min-width: 540px;
  user-select: none;
}
.heat-key {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  width: max-content;
  margin: 8px 0 0 34px;
  font-size: 0.72rem;
  font-variant-numeric: tabular-nums;
  color: var(--bc-text-secondary);
}
.heat-ramp {
  width: 96px;
  height: 7px;
  border-radius: 3px;
  background: linear-gradient(
    to right,
    var(--bc-bg-surface-elevated),
    color-mix(in srgb, var(--bc-accent) 48%, var(--bc-bg-surface))
  );
}
.heat-ramp.diverging {
  background: linear-gradient(
    to right,
    color-mix(in srgb, var(--plate-negative) 48%, var(--bc-bg-surface)),
    var(--bc-bg-surface) 50%,
    color-mix(in srgb, var(--bc-accent) 48%, var(--bc-bg-surface))
  );
}
.heat-zero {
  position: absolute;
  top: 100%;
  left: 50%;
  transform: translateX(-50%);
}
.heat-key:has(.heat-zero) {
  margin-bottom: 14px;
}

.grid-heading,
.grid-well {
  border: 1px solid transparent;
  color: var(--bc-text-secondary);
  background: transparent;
  font: inherit;
  font-size: 0.75rem;
  cursor: pointer;
  min-width: 0;
  padding: 0;
}
.grid-heading {
  min-height: 28px;
}
.grid-well {
  min-height: 38px;
  border-radius: 5px;
  border-color: var(--bc-border-subtle);
  background: var(--bc-bg-surface-elevated);
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.grid-well.assigned {
  color: var(--bc-text-primary);
}
.grid-heading:hover,
.grid-well:hover {
  border-color: var(--bc-accent);
}
.grid-well.highlighted {
  border-color: var(--bc-accent);
  background: var(--bc-bg-selected);
}
.grid-well.excluded {
  opacity: 0.65;
  text-decoration: line-through;
  border-style: dashed;
}
.grid-well.locked {
  border-top: 3px double var(--bc-accent);
}
.grid-well[aria-pressed="true"] {
  outline: 2px solid var(--bc-accent);
  outline-offset: -2px;
}
.grid-well:focus-visible,
.grid-heading:focus-visible {
  outline: 2px solid var(--bc-accent);
  outline-offset: 1px;
}
.plate-mini {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 2px;
}
.plate-mini span {
  aspect-ratio: 1.2;
  border-radius: 2px;
  background: var(--bc-border-subtle);
}
.plate-mini .assigned {
  background: color-mix(in srgb, var(--bc-accent) 52%, var(--bc-bg-surface));
}
</style>
