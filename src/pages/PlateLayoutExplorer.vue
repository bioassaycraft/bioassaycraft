<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import BcTooltip from "../components/common/BcTooltip.vue";
import MobileToolHeader from "../components/common/MobileToolHeader.vue";
import ToolTopbar from "../components/common/ToolTopbar.vue";
import { plateCopy } from "../i18n/plate-layout.js";
import {
  columns,
  createLayout,
  parsePlate,
  readSavedLayouts,
  rectangle,
  rows,
  snapshotLayout,
  summarizeLayout,
  maxLayoutGroups,
  templates,
  toCsv,
  wells,
} from "../lib/statistics/plate-layout.js";
import { useLocale } from "../utils/locale";

const { locale, setLocale } = useLocale();
const copy = computed(() => plateCopy[locale.value]);
const draft = ref("");
const readings = ref(wells.map(() => null));
const error = ref(null);
const applied = ref(false);
const storageKey = "bioassaycraft.plate-layouts.v1";
const workingLayouts = ref([]);
const savedLayouts = ref([]);
const activeId = ref(null);
const groupCount = ref(null);
const template = ref("");
const saveStatus = ref("");
const layout = computed(() => workingLayouts.value.find(({ id }) => id === activeId.value));
const savedLayout = computed(() => savedLayouts.value.find(({ id }) => id === activeId.value));
const dirty = computed(() => JSON.stringify(layout.value) !== JSON.stringify(savedLayout.value));
const results = computed(() =>
  savedLayouts.value.map((scheme) => summarizeLayout(readings.value, scheme)),
);
const summary = computed(() => layout.value && summarizeLayout(readings.value, layout.value));
const heading = ref(null);
const isHeaderMorphed = ref(false);
let headerObserver;

onMounted(() => {
  try {
    savedLayouts.value = readSavedLayouts(window.localStorage.getItem(storageKey));
    workingLayouts.value = savedLayouts.value.map(snapshotLayout);
    activeId.value = workingLayouts.value[0]?.id ?? null;
  } catch {
    // Users can still save and compare layouts within the page when browser storage is disabled.
  }
  if ("IntersectionObserver" in window) {
    headerObserver = new IntersectionObserver(
      ([entry]) => {
        isHeaderMorphed.value = !entry.isIntersecting && entry.boundingClientRect.bottom <= 48;
      },
      { rootMargin: "-48px 0px 0px 0px" },
    );
    headerObserver.observe(heading.value);
  }
});
onBeforeUnmount(() => headerObserver?.disconnect());

const view = ref("raw");
const target = ref(0);
const selection = ref([]);
const boxSelection = ref(false);
const lastSelected = computed(() => selection.value.at(-1));
let anchor = null;
let drag = null;

const layoutName = (scheme) => scheme.name.trim() || `${copy.value.layout} ${scheme.id}`;
const groupName = (scheme, index) => scheme.groups[index]?.trim() || `G${index + 1}`;
const assignmentName = (scheme, index) => {
  const group = scheme.assignments[index];
  if (group === "excluded") return copy.value.excluded;
  return group === null ? copy.value.noGroup : groupName(scheme, group);
};
const number = (value) => {
  if (value == null || Number.isNaN(value)) return "—";
  if (!Number.isFinite(value)) return value < 0 ? "−∞" : "∞";
  return value === 0 ? "0" : String(Number(value.toPrecision(6)));
};
const readError = computed(() =>
  error.value
    ? [copy.value[error.value.error], error.value.row, error.value.well].filter(Boolean).join(" ")
    : "",
);

function applyValues() {
  const parsed = parsePlate(draft.value);
  error.value = parsed.error ? parsed : null;
  applied.value = !parsed.error;
  if (parsed.values) readings.value = parsed.values;
}

function clearSelection() {
  selection.value = [];
  anchor = null;
}

function switchLayout() {
  saveStatus.value = "";
  clearSelection();
  target.value = 0;
}

function selectGroupCount() {
  template.value = "";
}

function addLayout() {
  if (!groupCount.value || !template.value) return;
  const id = 1 + Math.max(0, ...workingLayouts.value.map((scheme) => scheme.id));
  const scheme = createLayout(template.value, id, groupCount.value);
  scheme.name = `${copy.value.layout} ${id}`;
  workingLayouts.value.push(scheme);
  activeId.value = id;
  switchLayout();
  view.value = "colors";
}

function saveLayout() {
  const snapshot = snapshotLayout(layout.value);
  const index = savedLayouts.value.findIndex(({ id }) => id === snapshot.id);
  if (index === -1) savedLayouts.value.push(snapshot);
  else savedLayouts.value[index] = snapshot;

  try {
    window.localStorage.setItem(storageKey, JSON.stringify(savedLayouts.value));
    saveStatus.value = "saved";
  } catch {
    saveStatus.value = "savedForPage";
  }
}

function selectWell(index, shift) {
  if (shift && anchor !== null) {
    selection.value = [...new Set([...selection.value, ...rectangle(anchor, index)])];
    return;
  }
  anchor = index;
  selection.value = selection.value.includes(index)
    ? selection.value.filter((selected) => selected !== index)
    : [...selection.value, index];
}

function startDrag(event) {
  const cell = event.target.closest("[data-well]");
  if (!cell || event.button !== 0 || !event.isPrimary || event.shiftKey) return;
  if (event.pointerType !== "mouse" && !boxSelection.value) return;
  drag = {
    pointer: event.pointerId,
    start: Number(cell.dataset.well),
    initial: selection.value,
    moved: false,
  };
  cell.setPointerCapture(event.pointerId);
}

function moveDrag(event) {
  if (drag?.pointer !== event.pointerId) return;
  const cell = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-well]");
  if (!cell || !event.currentTarget.contains(cell)) return;
  const index = Number(cell.dataset.well);
  if (index === drag.start && !drag.moved) return;
  drag.moved = true;
  selection.value = [...new Set([...drag.initial, ...rectangle(drag.start, index)])];
  anchor = drag.start;
}

function endDrag(event) {
  if (drag?.pointer !== event.pointerId) return;
  if (event.type === "pointercancel" && drag.moved) selection.value = drag.initial;
  // A pointer click follows pointerup. Keep the drag flag until that click.
  const finished = drag;
  window.setTimeout(() => {
    if (drag === finished) drag = null;
  }, 0);
}

function clickWell(event, index) {
  if (event.detail && drag?.moved) return;
  selectWell(index, event.shiftKey);
}

function assign() {
  for (const index of selection.value) layout.value.assignments[index] = target.value;
  clearSelection();
  view.value = "colors";
}

function addGroup() {
  const groups = layout.value.groups;
  if (groups.length >= maxLayoutGroups) return;
  groups.push(`G${groups.length + 1}`);
  target.value = groups.length - 1;
}

function download(filename, rows) {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportWells() {
  if (!savedLayouts.value.length) {
    download("plate-wells.csv", [
      ["Well", "Raw value"],
      ...wells.map((well, index) => [well, readings.value[index]]),
    ]);
    return;
  }
  download("plate-wells.csv", [
    ["Layout ID", "Layout", "Layout type", "Well", "Raw value", "Status", "Group ID", "Group"],
    ...savedLayouts.value.flatMap((scheme) =>
      wells.map((well, index) => {
        const group = scheme.assignments[index];
        const assigned = Number.isInteger(group);
        return [
          scheme.id,
          layoutName(scheme),
          scheme.kind,
          well,
          readings.value[index],
          assigned ? "assigned" : (group ?? "unassigned"),
          assigned ? group + 1 : null,
          assigned ? groupName(scheme, group) : null,
        ];
      }),
    ),
  ]);
}

function exportResults() {
  download("plate-results.csv", [
    [
      "Layout ID",
      "Layout",
      "Layout type",
      "Result",
      "Group ID",
      "Source or group",
      "n",
      "Mean",
      "SD",
      "CV (%)",
      "DF",
      "SS",
      "MS",
      "F",
      "p-value",
      "Observed groups",
      "Pooled SD",
      "Pooled CV (%)",
      "Range of group means",
    ],
    ...savedLayouts.value.flatMap((scheme, index) => {
      const prefix = [scheme.id, layoutName(scheme), scheme.kind];
      const result = results.value[index];
      return [
        ...result.groups.map((group) => [
          ...prefix,
          "Group",
          group.id,
          groupName(scheme, group.id - 1),
          group.n,
          group.mean,
          group.sd,
          group.cv,
        ]),
        ...result.anova.map((row) => [
          ...prefix,
          "ANOVA",
          null,
          plateCopy.en[row.key],
          null,
          null,
          null,
          null,
          row.df,
          row.ss,
          row.ms,
          row.f,
          row.p,
        ]),
        [
          ...prefix,
          "Comparison",
          null,
          null,
          result.n,
          null,
          null,
          null,
          null,
          null,
          null,
          result.anova[0].f,
          result.anova[0].p,
          result.groupCount,
          result.pooledSd,
          result.pooledCv,
          result.meanRange,
        ],
      ].map((record) => Array.from({ length: 19 }, (_, column) => record[column]));
    }),
  ]);
}

const comparison = [
  ["n", (result) => result.n],
  ["group", (result) => result.groupCount],
  ["pooledSd", (result) => result.pooledSd],
  ["pooledCv", (result) => result.pooledCv],
  ["meanRange", (result) => result.meanRange],
  ["anovaDf", (result) => `${result.anova[0].df}, ${result.anova[1].df}`],
  ["F", (result) => result.anova[0].f],
  ["p-value", (result) => result.anova[0].p],
];
</script>

<template>
  <div class="plate-page">
    <ToolTopbar
      class="plate-desktop-header"
      :title="copy.title"
      :language="locale"
      :language-label="copy.language"
      :home-label="copy.home"
      :is-morphed="isHeaderMorphed"
      @set-language="setLocale"
    />
    <MobileToolHeader
      class="plate-mobile-header"
      :aria-label="copy.title"
      :page-title="copy.title"
      selector-label=""
      :options="[]"
      selected-value=""
      :show-selector="false"
      :language="locale"
      :language-label="copy.language"
      :home-label="copy.home"
      @set-language="setLocale"
    />

    <main class="plate-main">
      <header ref="heading" class="plate-heading">
        <h1>{{ copy.title }}</h1>
        <p>{{ copy.intro }}</p>
      </header>

      <section class="panel plate-panel">
        <h2>
          <label for="plate-values">{{ copy.data }}</label>
        </h2>
        <p id="plate-paste-help">{{ copy.paste }}</p>
        <textarea
          id="plate-values"
          v-model="draft"
          rows="4"
          wrap="off"
          spellcheck="false"
          :aria-describedby="error ? 'plate-paste-help plate-paste-error' : 'plate-paste-help'"
          :aria-invalid="Boolean(error)"
          @input="
            error = null;
            applied = false;
          "
        ></textarea>
        <div class="plate-controls">
          <button type="button" class="primary" @click="applyValues">{{ copy.apply }}</button>
          <span v-if="error" id="plate-paste-error" role="alert">{{ readError }}</span>
          <span v-else-if="applied" role="status">{{ copy.applied }} · {{ readings.filter((value) => value !== null).length }}/96</span>
        </div>
        <p>{{ copy.local }}</p>
      </section>

      <section class="panel plate-panel">
        <h2>{{ copy.scheme }}</h2>
        <div class="plate-controls">
          <label>{{ copy.groupCount }}
            <select v-model="groupCount" @change="selectGroupCount">
              <option :value="null" disabled>{{ copy.chooseGroupCount }}</option>
              <option v-for="count in maxLayoutGroups" :key="count" :value="count">
                {{ count }}
              </option>
            </select>
          </label>
          <label>{{ copy.template }}
            <select
              v-model="template"
              :disabled="!groupCount"
              aria-describedby="plate-template-help"
            >
              <option value="" disabled>{{ copy.chooseTemplate }}</option>
              <option v-for="key in templates" :key="key" :value="key">
                {{ copy[key] }}
              </option>
            </select>
          </label>
          <button type="button" :disabled="!groupCount || !template" @click="addLayout">
            {{ copy.add }}
          </button>
        </div>
        <p id="plate-template-help">{{ copy.templateHelp }}</p>
        <template v-if="layout">
          <div class="plate-controls plate-editor">
            <label>{{ copy.currentLayout }}
              <select v-model="activeId" @change="switchLayout">
                <option v-for="scheme in workingLayouts" :key="scheme.id" :value="scheme.id">
                  {{ layoutName(scheme) }}
                </option>
              </select>
            </label>
            <label>{{ copy.name }} <input v-model="layout.name" maxlength="64" /></label>
            <label>{{ copy.kind }}
              <select v-model="layout.kind">
                <option value="hypothetical">{{ copy.hypothetical }}</option>
                <option value="actual">{{ copy.actual }}</option>
              </select>
            </label>
            <button type="button" class="primary" @click="saveLayout">{{ copy.save }}</button>
            <span role="status">{{ copy[dirty ? "unsaved" : saveStatus || "saved"] }}</span>
          </div>
          <p>{{ copy.assumptions }}</p>

          <div class="plate-controls">
            <div class="plate-views" role="group" :aria-label="copy.view">
              <button
                v-for="key in ['raw', 'colors']"
                :key="key"
                type="button"
                :aria-pressed="view === key"
                @click="view = key"
              >
                {{ copy[key] }}
              </button>
            </div>
            <label class="plate-checkbox">
              <input v-model="boxSelection" type="checkbox" /> {{ copy.drag }}
            </label>
          </div>
          <p id="plate-selection-help">{{ copy.selectHelp }}</p>
          <div class="plate-scroll">
            <table
              class="well-table"
              :class="{ 'box-selection': boxSelection }"
              :aria-label="copy.view"
              aria-describedby="plate-selection-help"
              @pointerdown="startDrag"
              @pointermove="moveDrag"
              @pointerup="endDrag"
              @pointercancel="endDrag"
            >
              <thead>
                <tr>
                  <td></td>
                  <th v-for="column in columns" :key="column" scope="col">{{ column }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, r) in rows" :key="row">
                  <th scope="row">{{ row }}</th>
                  <td v-for="(column, c) in columns" :key="column">
                    <button
                      v-for="index in [r * 12 + c]"
                      :key="index"
                      type="button"
                      class="well"
                      :class="{ excluded: layout.assignments[index] === 'excluded' }"
                      :style="
                        view === 'colors' && Number.isInteger(layout.assignments[index])
                          ? { '--well-hue': (layout.assignments[index] * 137.508 + 218) % 360 }
                          : null
                      "
                      :data-well="index"
                      :aria-pressed="selection.includes(index)"
                      :title="`${wells[index]} · ${readings[index] ?? '—'} · ${assignmentName(layout, index)}`"
                      :aria-label="`${wells[index]} · ${readings[index] ?? '—'} · ${assignmentName(layout, index)}`"
                      @click="clickWell($event, index)"
                    >
                      {{
                        view === "raw"
                          ? number(readings[index])
                          : layout.assignments[index] === "excluded"
                            ? "×"
                            : Number.isInteger(layout.assignments[index])
                              ? `G${layout.assignments[index] + 1}`
                              : "—"
                      }}
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="plate-controls">
            <span role="status">{{ copy.selected }} · {{ selection.length }}
              <template v-if="lastSelected !== undefined">
                · {{ wells[lastSelected] }} · {{ readings[lastSelected] ?? "—" }} ·
                {{ assignmentName(layout, lastSelected) }}
              </template>
            </span>
            <label>{{ copy.target }}
              <select v-model="target">
                <option v-for="(_, index) in layout.groups" :key="index" :value="index">
                  G{{ index + 1 }} · {{ groupName(layout, index) }}
                </option>
                <option :value="null">{{ copy.noGroup }}</option>
                <option value="excluded">{{ copy.excluded }}</option>
              </select>
            </label>
            <button type="button" class="primary" :disabled="!selection.length" @click="assign">
              {{ copy.assign }}
            </button>
            <button type="button" :disabled="!selection.length" @click="clearSelection">
              {{ copy.clear }}
            </button>
          </div>
          <details>
            <summary>{{ copy.groupNames }}</summary>
            <div class="plate-controls group-editors">
              <label v-for="(_, index) in layout.groups" :key="index">G{{ index + 1 }}
                <input
                  v-model="layout.groups[index]"
                  :placeholder="`G${index + 1}`"
                  maxlength="64"
                />
              </label>
              <button
                type="button"
                :disabled="layout.groups.length >= maxLayoutGroups"
                @click="addGroup"
              >
                {{ copy.addGroup }}
              </button>
            </div>
          </details>
        </template>
      </section>

      <section v-if="layout" class="panel plate-panel">
        <h2>{{ copy.stats }} · {{ layoutName(layout) }}</h2>
        <div class="plate-scroll">
          <table class="plate-results" :aria-label="copy.stats">
            <thead>
              <tr>
                <th scope="col">{{ copy.group }}</th>
                <th scope="col">n</th>
                <th scope="col">Mean</th>
                <th scope="col">SD</th>
                <th scope="col"><BcTooltip :text="copy.cvHelp">CV (%)</BcTooltip></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="group in summary.groups" :key="group.id">
                <th scope="row">G{{ group.id }} · {{ groupName(layout, group.id - 1) }}</th>
                <td>{{ group.n }}</td>
                <td>{{ number(group.mean) }}</td>
                <td>{{ number(group.sd) }}</td>
                <td>{{ number(group.cv) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="summary.hasSingletons">{{ copy.singleton }}</p>
        <h2>{{ copy.anova }}</h2>
        <div class="plate-scroll">
          <table class="plate-results" :aria-label="copy.anova">
            <thead>
              <tr>
                <th scope="col">{{ copy.source }}</th>
                <th v-for="key in ['DF', 'SS', 'MS', 'F', 'p-value']" :key="key" scope="col">
                  {{ key }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in summary.anova" :key="row.key">
                <th scope="row">{{ copy[row.key] }}</th>
                <td v-for="key in ['df', 'ss', 'ms', 'f', 'p']" :key="key">
                  {{ number(row[key]) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="summary.groupCount < 2 || !summary.anova[1].df">{{ copy.insufficient }}</p>
        <p v-else-if="summary.zeroResidual">{{ copy.zeroResidual }}</p>
      </section>

      <section class="panel plate-panel">
        <h2>{{ copy.compare }}</h2>
        <p v-if="!savedLayouts.length">{{ copy.emptyCompare }}</p>
        <p v-else>{{ copy.comparisonNote }}</p>
        <div v-if="savedLayouts.length" class="plate-scroll">
          <table class="plate-results" :aria-label="copy.compare">
            <thead>
              <tr>
                <td></td>
                <th v-for="scheme in savedLayouts" :key="scheme.id" scope="col">
                  {{ layoutName(scheme) }} <small>{{ copy[scheme.kind] }}</small>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="[key, read] in comparison" :key="key">
                <th scope="row">
                  <BcTooltip
                    v-if="key === 'meanRange' || key === 'pooledCv'"
                    :text="key === 'meanRange' ? copy.rangeHelp : copy.cvHelp"
                  >
                    {{ copy[key] }}
                  </BcTooltip>
                  <template v-else>{{ copy[key] ?? key }}</template>
                </th>
                <td v-for="(result, index) in results" :key="savedLayouts[index].id">
                  {{ key === "anovaDf" ? read(result) : number(read(result)) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="applied || savedLayouts.length" class="plate-controls">
          <button type="button" @click="exportWells">
            {{ savedLayouts.length ? copy.exportWells : copy.exportRaw }}
          </button>
          <button v-if="savedLayouts.length" type="button" @click="exportResults">
            {{ copy.exportResults }}
          </button>
        </div>
      </section>
    </main>
  </div>
</template>

<style scoped>
.plate-page {
  --topbar-sticky-height: 48px;
  --paper: var(--bc-bg-page);
  --ink: var(--bc-text-primary);
  --muted: var(--bc-text-secondary);
  --soft-line: var(--bc-border-subtle);
  --accent: var(--bc-accent);
  --accent-border: var(--bc-accent-border);
  --focus-ring: var(--bc-focus-ring);
  --panel-soft: var(--bc-bg-surface-elevated);
  --selected-bg: var(--bc-bg-selected);
}

.plate-mobile-header {
  display: none;
}

.plate-main {
  display: grid;
  gap: 18px;
  width: min(var(--bc-content-max), calc(100% - var(--bc-container-inline, 48px)));
  margin-inline: auto;
  padding-block: calc(var(--topbar-sticky-height) + 10px) 36px;
}

.plate-heading {
  display: grid;
  gap: 8px;
  padding-block: 4px 5px;
}
.plate-heading h1 {
  margin: 0;
  font-size: clamp(1.5rem, 2.1vw, 2rem);
  font-weight: 600;
  line-height: 1.15;
}
.plate-editor {
  padding-top: 12px;
  border-top: 1px solid var(--app-rule-subtle);
}
.plate-panel {
  display: grid;
  gap: 12px;
  min-width: 0;
  padding: clamp(14px, 2.4vw, 24px);
}
.plate-panel h2,
.plate-main p {
  margin: 0;
}
.plate-main p,
.plate-results small {
  color: var(--app-muted);
}
.plate-panel h2 {
  font-size: 1.15rem;
}
.plate-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 8px 12px;
}
.plate-controls label {
  display: grid;
  gap: 4px;
  min-width: 0;
  font-size: 0.875rem;
}
.plate-controls .plate-checkbox {
  display: inline-flex;
  align-items: center;
  min-height: 38px;
}
.plate-controls span {
  align-self: center;
}
.plate-controls button,
.plate-controls select,
.plate-controls input:not([type="checkbox"]),
.plate-panel textarea {
  min-height: 38px;
  border: 1px solid var(--app-rule);
  border-radius: var(--bc-control-radius);
  background: var(--app-surface);
  color: var(--app-text);
  font: inherit;
  padding: 6px 10px;
  max-width: 100%;
}
.plate-panel textarea {
  width: 100%;
  resize: vertical;
  font-family: "IBM Plex Mono", monospace;
}
.plate-panel button:not(:disabled),
.plate-panel summary {
  cursor: pointer;
}
.plate-panel button:disabled {
  opacity: 0.55;
}
.plate-controls button.primary,
.plate-views button[aria-pressed="true"] {
  border-color: var(--app-accent);
  background: var(--app-accent-soft);
  color: var(--app-text);
}
.plate-views {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.group-editors {
  margin-top: 8px;
}
.group-editors input {
  width: 10rem;
}
.plate-scroll {
  max-width: 100%;
  overflow-x: auto;
}
.well-table {
  width: 100%;
  table-layout: fixed;
  min-width: 650px;
  border-spacing: 3px;
  user-select: none;
}
.well-table th {
  font-size: 0.8rem;
}
.well-table th:first-child,
.well-table thead td:first-child {
  width: 22px;
}
.well-table.box-selection {
  touch-action: none;
}
.well {
  width: 100%;
  min-height: 38px;
  overflow: hidden;
  padding: 2px;
  border: 1px solid var(--app-rule);
  border-radius: 7px;
  background: var(--app-section);
  color: var(--app-text);
  font:
    0.72rem "IBM Plex Mono",
    monospace;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.well[style] {
  background: color-mix(in srgb, hsl(var(--well-hue) 73% 55%) 28%, var(--app-surface));
}
.well.excluded {
  text-decoration: line-through;
  opacity: 0.65;
}
.well[aria-pressed="true"] {
  outline: 2px solid var(--app-accent);
  outline-offset: -2px;
}
.well:focus-visible {
  outline: 2px dashed var(--app-text);
  outline-offset: -3px;
}
.plate-results {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}
.plate-results :is(th, td) {
  padding: 8px 12px;
  border-bottom: 1px solid var(--app-rule-subtle);
  text-align: right;
  white-space: nowrap;
}
.plate-results :is(th, td):first-child {
  text-align: left;
}
.plate-results th {
  font-size: 0.87rem;
}
.plate-results small {
  display: block;
  font-weight: normal;
}

@media (max-width: 767px) {
  .plate-mobile-header {
    --mobile-header-bleed: 0px;
    --mobile-header-bleed-negative: 0px;
    display: grid;
  }
  .plate-desktop-header {
    display: none;
  }
  .plate-main {
    width: calc(100% - 32px);
    padding-top: 0;
  }
  .plate-heading h1 {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .plate-panel {
    font-size: 0.92rem;
  }
}
</style>
