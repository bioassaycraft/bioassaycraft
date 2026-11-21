<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import BcTooltip from "../components/common/BcTooltip.vue";
import MobileToolHeader from "../components/common/MobileToolHeader.vue";
import ToolTopbar from "../components/common/ToolTopbar.vue";
import PlateGrid from "../components/plate-layout/PlateGrid.vue";
import PlateAnovaTable, { formatNumber } from "../components/plate-layout/PlateAnovaTable.vue";
import PlateTrends from "../components/plate-layout/PlateTrends.vue";
import { plateCopy } from "../i18n/plate-layout.js";
import {
  capacityError,
  createLayout,
  editMapping,
  emptyResponses,
  parsePlate,
  randomizeLayout,
  summarizeLayout,
  templates,
  toCsv,
  wells,
} from "../lib/statistics/plate-layout.js";
import {
  createTrial,
  createWorkspace,
  legacyKey,
  MAX_RECORDS,
  parseWorkspace,
  storageKey,
} from "../lib/statistics/plate-workspace.js";
import { useLocale } from "../utils/locale";
import { animateElement, getPanelEnterKeyframes } from "../utils/motion.js";

const { locale, setLocale } = useLocale();
const copy = computed(() => plateCopy[locale.value]);
const project = ref(createWorkspace(plateCopy.zh));
const activeLayout = ref("adjacent");
const activeTrial = ref("");
const tab = ref("design");
const layer = ref("treatment");
const selection = ref([]);
const highlight = ref("");
const treatment = ref("");
const treatmentName = ref("");
const block = ref("B1");
const replicate = ref(1);
const seed = ref("");
const customTreatments = ref(6);
const customReplicates = ref(4);
const customError = computed(() => capacityError(customTreatments.value, customReplicates.value));
const customWarning = computed(() => {
  if (customError.value) return null;
  if (customTreatments.value < 2) return "fewTreatments";
  return customReplicates.value === 1 ? "noResidualDf" : null;
});
const templatesPreview = Object.keys(templates).map((key) => createLayout(key, key, ""));
const notice = ref("");
const storageFailed = ref(false);
const legacy = ref(null);
const comparisonIds = ref(["adjacent", "quadrant"]);
const drafts = ref(new Map());
const histories = ref(new Map());
const heading = ref(null);
const platePanel = ref(null);
const settingsOpen = ref(true);
const workspace = ref(null);
const isMorphed = ref(false);
let observer;
let mounted = false;

const isExperiment = computed(() => project.value.mode === "experiment");
const baseLayout = computed(() =>
  project.value.layouts.find(({ id }) => id === activeLayout.value),
);
const trial = computed(() => project.value.trials.find(({ id }) => id === activeTrial.value));
const layout = computed(() => (isExperiment.value ? trial.value?.layout : baseLayout.value));
const layoutKey = computed(() =>
  layout.value
    ? isExperiment.value
      ? "trial:" + trial.value.id
      : "layout:" + layout.value.id
    : "",
);
const dataKey = computed(() => (isExperiment.value ? layoutKey.value : "uniformity"));
const values = computed(() =>
  isExperiment.value ? (trial.value?.responses ?? emptyResponses()) : project.value.uniformity,
);
const result = computed(
  () =>
    layout.value &&
    summarizeLayout(values.value, layout.value, {
      inference: !isExperiment.value || trial.value.independent,
    }),
);
const designIssue = computed(() => {
  if (!layout.value || result.value?.error !== "noData") return null;
  const check = summarizeLayout(wells.map(() => 0), layout.value, { inference: false });
  return check.error === "noData" ? null : check.error;
});
const gridValues = computed(() =>
  layer.value === "residual" ? result.value?.residuals : values.value,
);
const detailIndex = computed(() => (selection.value.length === 1 ? selection.value[0] : null));
const detail = computed(() => layout.value?.mapping[detailIndex.value]);
const toMatrix = (readings) =>
  Array.from({ length: 8 }, (_, i) => readings.slice(i * 12, i * 12 + 12).join("\t")).join("\n");
const draft = computed({
  get: () => drafts.value.get(dataKey.value) ?? toMatrix(values.value),
  set: (value) => drafts.value.set(dataKey.value, value),
});
const pending = computed(() => drafts.value.has(dataKey.value));
const pasteError = computed(() => (pending.value ? parsePlate(draft.value) : {}));
const history = computed(() => histories.value.get(layoutKey.value));
const labelLayout = (scheme) =>
  scheme.name === plateCopy.zh[scheme.kind] ? copy.value[scheme.kind] : scheme.name;
const trialLabel = (item) => labelLayout(item.layout) + " / " + item.name;
const candidates = computed(() =>
  isExperiment.value
    ? project.value.trials.map((item) => ({
        id: item.id,
        source: item.id,
        name: trialLabel(item),
        layout: item.layout,
        values: item.responses,
        inference: item.independent,
      }))
    : project.value.layouts.map((scheme) => ({
        id: scheme.id,
        source: "uniformity",
        name: labelLayout(scheme),
        layout: scheme,
        values: project.value.uniformity,
        inference: true,
      })),
);
const comparison = computed(() =>
  comparisonIds.value.flatMap((id) => {
    const item = candidates.value.find((candidate) => candidate.id === id);
    return item
      ? [
          {
            ...item,
            result: summarizeLayout(item.values, item.layout, { inference: item.inference }),
          },
        ]
      : [];
  }),
);
const comparisonsPending = computed(() =>
  comparison.value.some(({ source }) =>
    drafts.value.has(isExperiment.value ? "trial:" + source : source),
  ),
);
const metric =
  (key, field) =>
  ({ result }) =>
    result.anova.find((row) => row.key === key)?.[field];
const comparisonRows = [
  ["model", ({ layout }) => copy.value[layout.model]],
  ["n", ({ result }) => result.n],
  ["treatmentMs", metric("treatment", "ms")],
  ["blockMs", metric("block", "ms")],
  ["residualMs", metric("residual", "ms")],
  ["treatmentF", metric("treatment", "f")],
  ["treatmentP", metric("treatment", "p")],
  ["treatmentDf", metric("treatment", "df")],
  ["blockDf", metric("block", "df")],
  ["residualDf", metric("residual", "df")],
  ["totalDf", metric("total", "df")],
];
const differing = computed(() =>
  [
    [
      "treatments",
      ({ layout }) =>
        new Set(layout.mapping.map(({ treatment }) => treatment).filter(Boolean)).size,
    ],
    [
      "replicationProfile",
      ({ layout }) =>
        Object.keys(layout.treatments)
          .map((id) => layout.mapping.filter((well) => well.treatment === id && !well.excluded).length)
          .filter(Boolean)
          .sort((a, b) => a - b)
          .join(","),
    ],
    ["wellSet", ({ result }) => result.includedWells.join(",")],
    ["n", ({ result }) => result.n],
    ["model", ({ layout }) => layout.model],
    ["dataSource", ({ source }) => source],
  ]
    .filter(([, get]) => new Set(comparison.value.map(get)).size > 1)
    .map(([key]) => copy.value[key]),
);
const msMax = computed(() =>
  Math.max(
    0,
    ...comparison.value.flatMap((item) =>
      ["treatment", "residual"].map((key) => metric(key, "ms")(item)).filter(Number.isFinite),
    ),
  ),
);
const metricDisplay = (value) => (typeof value === "string" ? value : formatNumber(value));

onMounted(() => {
  settingsOpen.value = !window.matchMedia("(max-width: 767px)").matches;
  try {
    legacy.value = localStorage.getItem(legacyKey);
    const saved = localStorage.getItem(storageKey);
    if (saved !== null) replaceProject(parseWorkspace(saved));
  } catch {
    storageFailed.value = true;
  }
  mounted = true;
  if ("IntersectionObserver" in window) {
    observer = new IntersectionObserver(
      ([entry]) => {
        isMorphed.value = !entry.isIntersecting && entry.boundingClientRect.bottom <= 48;
      },
      { rootMargin: "-48px 0px 0px 0px" },
    );
    observer.observe(heading.value);
  }
  window.addEventListener("keydown", keyboardHistory);
});
onBeforeUnmount(() => {
  observer?.disconnect();
  window.removeEventListener("keydown", keyboardHistory);
});
watch(
  project,
  () => {
    if (!mounted) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(project.value));
      storageFailed.value = false;
    } catch {
      storageFailed.value = true;
    }
  },
  { deep: true, flush: "sync" },
);
watch(tab, () => animateElement(workspace.value, getPanelEnterKeyframes(4)), { flush: "post" });
watch(
  layoutKey,
  () => {
    selection.value = [];
    highlight.value = "";
    treatment.value = Object.keys(layout.value?.treatments ?? {})[0] ?? "";
    treatmentName.value = layout.value?.treatments[treatment.value] ?? "";
    seed.value = layout.value?.seed ?? "";
    notice.value = "";
  },
  { immediate: true },
);
watch(
  () => layout.value?.seed,
  (value) => {
    seed.value = value ?? "";
  },
  { immediate: true },
);
watch(
  () => layout.value?.treatments[treatment.value],
  (name) => {
    treatmentName.value = name ?? "";
  },
  { immediate: true },
);
watch(detail, (well) => {
  if (!well) return;
  if (well.treatment) {
    treatment.value = well.treatment;
    if (layer.value === "treatment" || layer.value === "replicate") highlight.value = well.treatment;
  }
  if (well.block) block.value = well.block;
  if (well.replicate) replicate.value = well.replicate;
});
watch(isExperiment, () => {
  comparisonIds.value = candidates.value.slice(0, 2).map(({ id }) => id);
});

function replaceProject(next) {
  project.value = next;
  drafts.value.clear();
  histories.value.clear();
  activeLayout.value = next.layouts[0].id;
  activeTrial.value = next.trials[0]?.id ?? "";
  comparisonIds.value = candidates.value.slice(0, 2).map(({ id }) => id);
  selection.value = [];
}
function idFor(list, prefix) {
  let i = 1;
  while (list.some(({ id }) => id === prefix + i)) i++;
  return prefix + i;
}
function createFromTemplate(kind) {
  if (project.value.layouts.length >= MAX_RECORDS) {
    notice.value = "recordLimit";
    return;
  }
  const id = idFor(project.value.layouts, "layout-");
  const name =
    kind === "custom"
      ? copy.value.custom + " " + id.split("-")[1]
      : copy.value[kind] + " " + id.split("-")[1];
  const next = createLayout(kind, id, name, {
    treatments: customTreatments.value,
    replicates: customReplicates.value,
  });
  project.value.layouts.push(next);
  activeLayout.value = id;
  if (isExperiment.value) addTrial();
}
function chooseTemplate(kind) {
  const preset = project.value.layouts.find(({ id }) => id === kind);
  if (!preset) {
    createFromTemplate(kind);
    return;
  }
  activeLayout.value = preset.id;
  if (isExperiment.value) {
    activeTrial.value =
      project.value.trials.find(({ layoutId }) => layoutId === preset.id)?.id ?? "";
  }
}
function addTrial() {
  if (project.value.trials.length >= MAX_RECORDS) {
    notice.value = "recordLimit";
    return;
  }
  const id = idFor(project.value.trials, "trial-");
  project.value.trials.push(createTrial(id, "Trial " + id.split("-")[1], baseLayout.value));
  activeTrial.value = id;
  if (comparisonIds.value.length < 2) comparisonIds.value.push(id);
}
function chooseTrial(id) {
  activeTrial.value = id;
  if (trial.value) activeLayout.value = trial.value.layoutId;
}
function removeRecord() {
  if (!window.confirm(copy.value.confirmRemove)) return;
  const key = layoutKey.value;
  if (isExperiment.value) {
    const id = trial.value.id;
    project.value.trials = project.value.trials.filter((item) => item.id !== id);
    activeTrial.value = "";
    drafts.value.delete(key);
    comparisonIds.value = comparisonIds.value.filter((item) => item !== id);
  } else {
    const id = layout.value.id;
    project.value.layouts = project.value.layouts.filter((item) => item.id !== id);
    activeLayout.value = project.value.layouts[0].id;
    comparisonIds.value = comparisonIds.value.filter((item) => item !== id);
  }
  histories.value.delete(key);
}
const canRemove = computed(
  () =>
    !!layout.value &&
    (isExperiment.value ||
      (project.value.layouts.length > 1 &&
        !project.value.trials.some(({ layoutId }) => layoutId === layout.value.id))),
);
function putLayout(next) {
  if (isExperiment.value) {
    const changedInclusion = next.mapping.some((well, i) => {
      const previous = trial.value.layout.mapping[i];
      return (
        well.excluded !== previous.excluded ||
        Boolean(well.treatment) !== Boolean(previous.treatment)
      );
    });
    const index = project.value.trials.findIndex(({ id }) => id === activeTrial.value);
    project.value.trials[index] = {
      ...project.value.trials[index],
      layout: next,
      independent: !changedInclusion && project.value.trials[index].independent,
    };
  } else project.value.layouts[project.value.layouts.findIndex(({ id }) => id === next.id)] = next;
}
function changeLayout(next) {
  const state = history.value ?? { undo: [], redo: [] };
  histories.value.set(layoutKey.value, {
    undo: [...state.undo.slice(-49), layout.value],
    redo: [],
  });
  putLayout(next);
  notice.value = "";
}
function travel(direction) {
  const state = history.value;
  if (!state?.[direction].length) return;
  const other = direction === "undo" ? "redo" : "undo";
  const next = state[direction].pop();
  state[other].push(layout.value);
  putLayout(next);
}
function keyboardHistory(event) {
  if (
    tab.value !== "design" ||
    !(event.metaKey || event.ctrlKey) ||
    event.altKey ||
    event.target.closest?.("input, textarea, select, [contenteditable]")
  )
    return;
  const key = event.key.toLowerCase();
  if (key !== "z" && key !== "y") return;
  event.preventDefault();
  travel(key === "y" || event.shiftKey ? "redo" : "undo");
}
function edit(attribute, value) {
  if (!selection.value.length) return;
  if (attribute === "block" && value === "") {
    notice.value = "invalidId";
    return;
  }
  if (attribute === "replicate" && value !== null) {
    if (!detail.value?.treatment || !Number.isSafeInteger(value) || value < 1) {
      notice.value = "invalidId";
      return;
    }
    if (
      layout.value.mapping.some(
        (well, index) =>
          index !== detailIndex.value &&
          well.treatment === detail.value.treatment &&
          well.replicate === value,
      )
    ) {
      notice.value = "duplicateReplicate";
      return;
    }
  }
  changeLayout(editMapping(layout.value, selection.value, attribute, value));
}
function saveName(field, value) {
  const name = value.trim();
  if (!name) {
    notice.value = "invalidId";
    return;
  }
  if (field === "trial") trial.value.name = name;
  else if (field === "treatment")
    changeLayout({
      ...layout.value,
      treatments: { ...layout.value.treatments, [treatment.value]: name },
    });
  else changeLayout({ ...layout.value, name });
}
function addTreatment() {
  const index = wells.findIndex(
    (_, i) => !Object.hasOwn(layout.value.treatments, "T" + String(i + 1).padStart(2, "0")),
  );
  if (index < 0) return;
  const id = "T" + String(index + 1).padStart(2, "0");
  changeLayout({ ...layout.value, treatments: { ...layout.value.treatments, [id]: id } });
  treatment.value = id;
}
function randomize(again) {
  const next = again ? String(crypto.getRandomValues(new Uint32Array(1))[0]) : seed.value;
  try {
    changeLayout(randomizeLayout(layout.value, next));
  } catch (error) {
    notice.value = error.message;
  }
}
function applyReadings() {
  const parsed = parsePlate(draft.value);
  if (!parsed.values) return;
  if (isExperiment.value) {
    const index = project.value.trials.findIndex(({ id }) => id === activeTrial.value);
    project.value.trials[index] = { ...trial.value, responses: parsed.values, independent: false };
  } else {
    project.value.uniformity = parsed.values;
    project.value.simulated = false;
  }
  drafts.value.delete(dataKey.value);
  notice.value = "applied";
}
function simulate() {
  if (
    (pending.value || values.value.some(Number.isFinite)) &&
    !window.confirm(copy.value.confirmDemo)
  )
    return;
  project.value.uniformity = wells.map((_, i) =>
    Number(
      (1 + Math.floor(i / 12) * 0.052 + (i % 12) * 0.019 + Math.sin(i * 2.77) * 0.033).toFixed(5),
    ),
  );
  project.value.simulated = true;
  drafts.value.delete("uniformity");
}
function showSource(key) {
  layer.value = key;
  if (key === "treatment") highlight.value = detail.value?.treatment || highlight.value || treatment.value;
  platePanel.value?.scrollIntoView({ block: "nearest" });
}
function toggleComparison(id, checked) {
  comparisonIds.value = checked
    ? [...comparisonIds.value, id].slice(0, 4)
    : comparisonIds.value.filter((item) => item !== id);
}
function download(name, contents, type) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const anovaHeaders = [
  "Layout ID",
  "Layout",
  "Trial ID",
  "Trial",
  "Data source",
  "Model",
  "Included wells",
  "Source",
  "DF",
  "SS",
  "MS",
  "F",
  "p-value",
  "Status",
];
function anovaRows(scheme, output, source, selectedTrial) {
  const prefix = [scheme.id, labelLayout(scheme), selectedTrial?.id, selectedTrial?.name, source, scheme.model, output.n];
  if (output.error) return [[...prefix, "", "", "", "", "", "", output.error]];
  const status = output.zeroResidual ? "zeroResidual" : !output.inference ? "inferenceOff" : "";
  return output.anova.map(({ key, df, ss, ms, f, p }) => [
    ...prefix,
    key,
    df,
    ss,
    ms,
    f,
    p,
    status,
  ]);
}
function exportCsv(kind) {
  const source = isExperiment.value
    ? "trial"
    : project.value.simulated
      ? "simulated uniformity"
      : "uniformity";
  const exports = {
    raw: () => [
      ["Well", "Response", "Data source", "Trial ID"],
      ...wells.map((well, index) => [
        well,
        values.value[index],
        source,
        isExperiment.value ? trial.value.id : "",
      ]),
    ],
    mapping: () => [
      [
        "Well",
        "Layout ID",
        "Trial ID",
        "Treatment ID",
        "Treatment name",
        "Replicate ID",
        "Block ID",
        "Excluded",
        "Locked",
      ],
      ...layout.value.mapping.map((well, index) => [
        wells[index],
        layout.value.id,
        isExperiment.value ? trial.value.id : "",
        well.treatment,
        layout.value.treatments[well.treatment],
        well.replicate,
        well.block,
        well.excluded,
        well.locked,
      ]),
    ],
    anova: () => [
      anovaHeaders,
      ...anovaRows(layout.value, result.value, source, isExperiment.value ? trial.value : null),
    ],
    comparison: () => [
      anovaHeaders,
      ...comparison.value.flatMap((item) =>
        anovaRows(
          item.layout,
          item.result,
          source,
          isExperiment.value ? project.value.trials.find(({ id }) => id === item.id) : null,
        ),
      ),
    ],
  };
  download("plate-" + kind + ".csv", toCsv(exports[kind]()), "text/csv;charset=utf-8");
}
async function importProject(event) {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    if (file.size > 10_000_000) throw new RangeError();
    const next = parseWorkspace(await file.text());
    if (!window.confirm(copy.value.confirmImport)) return;
    replaceProject(next);
    notice.value = "imported";
  } catch {
    notice.value = "invalidWorkspace";
  }
}
</script>

<template>
  <div class="plate-page">
    <ToolTopbar
      class="desktop-header"
      :title="copy.title"
      :language="locale"
      :language-label="copy.language"
      :home-label="copy.home"
      :is-morphed="isMorphed"
      @set-language="setLocale"
    />
    <MobileToolHeader
      class="mobile-header"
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
      <header ref="heading" class="heading">
        <h1>{{ copy.title }}</h1>
        <div class="context">
          <label>
            <select v-model="project.mode" :aria-label="copy.mode">
              <option value="uniformity">{{ copy.uniformity }}</option>
              <option value="experiment">{{ copy.experiment }}</option>
            </select>
          </label>
          <select
            v-if="isExperiment"
            :value="activeTrial"
            :aria-label="copy.trial"
            @change="chooseTrial($event.target.value)"
          >
            <option value="">{{ copy.chooseTrial }}</option>
            <option v-for="item in project.trials" :key="item.id" :value="item.id">
              {{ trialLabel(item) }}
            </option>
          </select>
          <select v-else v-model="activeLayout" :aria-label="copy.layout">
            <option v-for="scheme in project.layouts" :key="scheme.id" :value="scheme.id">
              {{ labelLayout(scheme) }}
            </option>
          </select>
        </div>
      </header>

      <div class="navigation">
        <nav :aria-label="copy.title" class="segmented">
          <button
            v-for="key in ['design', 'analysis', 'comparison']"
            :key="key"
            type="button"
            :aria-current="tab === key ? 'page' : undefined"
            @click="tab = key"
          >
            {{ copy[key] }}
          </button>
        </nav>
        <span v-if="!isExperiment && project.simulated" class="demo-marker">{{ copy.demo }}</span>
      </div>
      <p class="mode-note">{{ isExperiment ? copy.experimentNote : copy.uniformityNote }}</p>
      <p v-if="legacy" class="notice">
        {{ copy.legacy }}
        <button
          class="text-button"
          type="button"
          @click="download('plate-layouts-v1.json', legacy, 'application/json')"
        >
          {{ copy.legacyExport }}
        </button>
      </p>
      <p v-if="storageFailed" class="notice" role="status">{{ copy.storageError }}</p>
      <p v-if="notice" class="notice" role="status">{{ copy[notice] }}</p>

      <div v-if="tab !== 'comparison'" ref="workspace" class="workspace">
        <div class="workbench">
          <aside v-if="tab === 'design'" class="panel sidebar">
            <details :open="settingsOpen" @toggle="settingsOpen = $event.target.open">
              <summary>{{ copy.settings }}</summary>
              <div class="sidebar-content">
                <h2>{{ copy.templates }}</h2>
                <div class="template-list">
                  <button
                    v-for="preset in templatesPreview"
                    :key="preset.kind"
                    type="button"
                    class="template"
                    :aria-pressed="baseLayout?.kind === preset.kind"
                    @click="chooseTemplate(preset.kind)"
                  >
                    <PlateGrid preview :layout="preset" :copy="copy" />
                    <strong>{{ copy[preset.kind] }}</strong>
                    <span>{{ templates[preset.kind].treatments }} T ×
                      {{ templates[preset.kind].replicates }} R<span
                        v-if="templates[preset.kind].blocks"
                      >
                        · {{ templates[preset.kind].blocks }} B</span></span>
                    <small>{{ templates[preset.kind].treatments * templates[preset.kind].replicates }} /
                      96 {{ copy.occupied }}</small>
                  </button>
                </div>
                <details class="subsection">
                  <summary>{{ copy.custom }}</summary>
                  <div class="field-grid">
                    <label>{{ copy.treatments
                    }}<input v-model.number="customTreatments" type="number" min="1" max="96" /></label>
                    <label>{{ copy.replicates
                    }}<input v-model.number="customReplicates" type="number" min="1" max="96" /></label>
                  </div>
                  <p v-if="customError" class="notice" role="status">{{ copy[customError] }}</p>
                  <p v-else class="muted">
                    {{ customTreatments * customReplicates }} / 96 · {{ copy.customHint }}
                  </p>
                  <p v-if="customWarning" class="notice" role="status">{{ copy[customWarning] }}</p>
                  <button
                    type="button"
                    :disabled="!!customError"
                    @click="createFromTemplate('custom')"
                  >
                    {{ copy.addLayout }}
                  </button>
                </details>
                <div v-if="isExperiment" class="subsection">
                  <label>{{ copy.layout }}
                    <select v-model="activeLayout">
                      <option v-for="scheme in project.layouts" :key="scheme.id" :value="scheme.id">
                        {{ labelLayout(scheme) }}
                      </option>
                    </select>
                  </label>
                  <button type="button" @click="addTrial">{{ copy.newTrial }}</button>
                  <label v-if="trial">{{ copy.trialName }}
                    <input
                      :key="trial.id + trial.name"
                      :value="trial.name"
                      maxlength="120"
                      @change="saveName('trial', $event.target.value)"
                    />
                  </label>
                </div>
                <template v-if="layout">
                  <label>{{ copy.layoutName }}
                    <input
                      :key="layoutKey + layout.name"
                      :value="labelLayout(layout)"
                      maxlength="120"
                      @change="saveName('layout', $event.target.value)"
                    />
                  </label>
                  <div class="toolbar">
                    <button type="button" :disabled="!history?.undo.length" @click="travel('undo')">
                      {{ copy.undo }}
                    </button>
                    <button type="button" :disabled="!history?.redo.length" @click="travel('redo')">
                      {{ copy.redo }}
                    </button>
                  </div>
                  <div v-if="layout.kind === 'random'" class="subsection">
                    <label>{{ copy.seed }}<input v-model="seed" maxlength="120" /></label>
                    <div class="toolbar">
                      <button type="button" @click="randomize(false)">{{ copy.useSeed }}</button>
                      <button type="button" @click="randomize(true)">{{ copy.rerandomize }}</button>
                    </div>
                  </div>
                </template>
              </div>
            </details>
          </aside>

          <aside v-else class="panel sidebar data-sidebar">
            <h2>{{ copy.readings }}</h2>
            <template v-if="layout">
              <p class="muted">{{ copy.paste }}</p>
              <textarea
                v-model="draft"
                rows="8"
                spellcheck="false"
                :aria-label="copy.readings"
                wrap="off"
              ></textarea>
              <p v-if="pasteError.error" class="notice" role="status">
                {{ pasteError.well || pasteError.row }} {{ copy[pasteError.error] }}
              </p>
              <div class="toolbar">
                <button
                  type="button"
                  class="primary"
                  :disabled="!pending || !!pasteError.error"
                  @click="applyReadings"
                >
                  {{ copy.apply }}
                </button>
                <button v-if="pending" type="button" @click="drafts.delete(dataKey)">
                  {{ copy.resetDraft }}
                </button>
              </div>
              <button v-if="!isExperiment" type="button" @click="simulate">
                {{ copy.loadDemo }}
              </button>
              <label v-else class="checkbox">
                <input v-model="trial.independent" type="checkbox" />
                {{ copy.independent }}
              </label>
            </template>
            <p v-else>{{ copy.chooseTrial }}</p>
          </aside>

          <section v-if="layout" ref="platePanel" class="panel plate-panel">
            <div class="plate-title">
              <div>
                <h2>{{ labelLayout(layout) }}</h2>
                <small v-if="isExperiment">{{ trial.name }}</small>
              </div>
              <label class="model-control">
                <span>{{ copy.model }}
                  <BcTooltip :text="copy[layout.model + 'Formula']"><span aria-hidden="true">ⓘ</span></BcTooltip></span>
                <select
                  :value="layout.model"
                  @change="changeLayout({ ...layout, model: $event.target.value })"
                >
                  <option value="oneWay">{{ copy.oneWay }}</option>
                  <option value="blocked">{{ copy.blocked }}</option>
                </select>
              </label>
            </div>
            <div class="toolbar layer-bar" :aria-label="copy.layout">
              <button
                v-for="key in ['treatment', 'response', 'block', 'replicate', 'residual']"
                :key="key"
                :aria-pressed="layer === key"
                type="button"
                @click="layer = key"
              >
                {{ copy[key] }}
              </button>
            </div>
            <div class="plate-metadata">
              <label class="inline-field">{{ copy.highlight }}
                <select v-model="highlight">
                  <option value="">{{ copy.all }}</option>
                  <option v-for="(name, id) in layout.treatments" :key="id" :value="id">
                    {{ id === name ? id : id + " · " + name }}
                  </option>
                </select>
              </label>
              <span v-if="selection.length" aria-live="polite">{{ selection.length }} {{ copy.selected }}</span>
              <button
                v-if="selection.length"
                class="text-button"
                type="button"
                @click="selection = []"
              >
                {{ copy.clearSelection }}
              </button>
            </div>
            <PlateGrid
              :key="layoutKey"
              :layout="layout"
              :values="gridValues"
              :layer="layer"
              :selection="selection"
              :highlight="highlight"
              :copy="copy"
              @select="selection = $event"
            />
            <p v-if="tab === 'design' && !selection.length" class="muted">{{ copy.selectHint }}</p>
            <dl v-if="detail" class="well-detail">
              <div>
                <dt>Well</dt>
                <dd>{{ wells[detailIndex] }}</dd>
              </div>
              <div>
                <dt>{{ copy.treatment }}</dt>
                <dd>
                  {{
                    detail.treatment
                      ? detail.treatment +
                        (layout.treatments[detail.treatment] === detail.treatment
                          ? ""
                          : " · " + layout.treatments[detail.treatment])
                      : "—"
                  }}
                </dd>
              </div>
              <div>
                <dt>{{ copy.replicate }}</dt>
                <dd>{{ detail.replicate ?? "—" }}</dd>
              </div>
              <div>
                <dt>{{ copy.block }}</dt>
                <dd>{{ detail.block ?? "—" }}</dd>
              </div>
              <div>
                <dt>{{ copy.response }}</dt>
                <dd>{{ formatNumber(values[detailIndex]) }}</dd>
              </div>
              <div v-if="layer === 'residual'">
                <dt>{{ copy.residual }}</dt>
                <dd>{{ formatNumber(result.residuals[detailIndex]) }}</dd>
              </div>
            </dl>

            <div v-if="tab === 'design'" class="edit-panel">
              <div class="edit-row">
                <label>{{ copy.treatment }}
                  <select v-model="treatment">
                    <option disabled value="">—</option>
                    <option v-for="(name, id) in layout.treatments" :key="id" :value="id">
                      {{ id === name ? id : id + " · " + name }}
                    </option>
                  </select>
                </label>
                <button
                  type="button"
                  :disabled="!selection.length || !treatment"
                  @click="edit('treatment', treatment)"
                >
                  {{ copy.setTreatment }}
                </button>
                <button
                  type="button"
                  :disabled="!selection.length"
                  :aria-label="copy.clear + ' ' + copy.treatment"
                  @click="edit('treatment', null)"
                >
                  {{ copy.clear }}
                </button>
              </div>
              <div class="edit-row">
                <label>{{ copy.blockId }}<input v-model.trim="block" maxlength="120" /></label>
                <button
                  type="button"
                  :disabled="!selection.length || !block"
                  @click="edit('block', block)"
                >
                  {{ copy.setBlock }}
                </button>
                <button
                  type="button"
                  :disabled="!selection.length"
                  :aria-label="copy.clear + ' ' + copy.block"
                  @click="edit('block', null)"
                >
                  {{ copy.clear }}
                </button>
              </div>
              <div v-if="detail?.treatment" class="edit-row">
                <label>{{ copy.replicate }}<input v-model.number="replicate" type="number" min="1" /></label>
                <button type="button" @click="edit('replicate', replicate)">
                  {{ copy.setReplicate }}
                </button>
                <button
                  type="button"
                  :aria-label="copy.clear + ' ' + copy.replicate"
                  @click="edit('replicate', null)"
                >
                  {{ copy.clear }}
                </button>
              </div>
              <div v-if="selection.length" class="toolbar">
                <button type="button" @click="edit('excluded', true)">{{ copy.exclude }}</button>
                <button type="button" @click="edit('excluded', false)">{{ copy.restore }}</button>
                <template v-if="layout.kind === 'random'">
                  <button type="button" @click="edit('locked', true)">{{ copy.lock }}</button>
                  <button type="button" @click="edit('locked', false)">{{ copy.unlock }}</button>
                </template>
              </div>
              <details>
                <summary>{{ copy.treatmentName }}</summary>
                <div class="edit-row">
                  <label>{{ treatment || copy.treatmentName }}
                    <input v-model="treatmentName" :aria-label="copy.treatmentName" maxlength="120" /></label>
                  <button
                    type="button"
                    :disabled="!treatment || !treatmentName.trim()"
                    @click="saveName('treatment', treatmentName)"
                  >
                    {{ copy.rename }}
                  </button>
                  <button
                    type="button"
                    :disabled="Object.keys(layout.treatments).length >= 96"
                    @click="addTreatment"
                  >
                    {{ copy.addTreatment }}
                  </button>
                </div>
              </details>
            </div>
          </section>
          <section v-else class="panel plate-panel">
            <p>{{ copy.chooseTrial }}</p>
          </section>
        </div>

        <section v-if="result" class="panel result-panel">
          <div class="plate-title">
            <h2>{{ copy.anova }}</h2>
            <span class="muted">{{ copy.n }} <strong>{{ result.n }}</strong> · {{ copy.pooledSd }}
              <strong>{{ formatNumber(result.pooledSd) }}</strong></span>
          </div>
          <p v-if="pending" class="notice">{{ copy.draftNote }}</p>
          <p v-if="!isExperiment && !result.error" class="muted">{{ copy.exploratoryInference }}</p>
          <p v-if="designIssue" class="notice">{{ copy.design }} · {{ copy[designIssue] }}</p>
          <PlateAnovaTable :result="result" :copy="copy" interactive @source="showSource" />
          <details v-if="result.n">
            <summary>{{ copy.groupStats }}</summary>
            <div class="table-scroll">
              <table class="data-table">
                <thead>
                  <tr>
                    <th scope="col">{{ copy.treatment }}</th>
                    <th scope="col">n</th>
                    <th scope="col">Mean</th>
                    <th scope="col">SD</th>
                    <th scope="col">
                      CV
                      <BcTooltip :text="copy.cvNote"><span aria-hidden="true">ⓘ</span></BcTooltip>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="group in result.groups" :key="group.id">
                    <th scope="row">
                      <button
                        class="text-button"
                        type="button"
                        @click="
                          highlight = group.id;
                          layer = 'treatment';
                        "
                      >
                        {{ group.id === group.name ? group.id : group.id + " · " + group.name }}
                      </button>
                    </th>
                    <td>{{ group.n }}</td>
                    <td>{{ formatNumber(group.mean) }}</td>
                    <td>{{ formatNumber(group.sd) }}</td>
                    <td>{{ group.cv === null ? "—" : formatNumber(group.cv) + "%" }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </details>
          <PlateTrends
            v-if="result.n || values.some(Number.isFinite)"
            :values="result.error || layer === 'response' ? values : result.residuals"
            :residual="!result.error && layer !== 'response'"
            :copy="copy"
          />
        </section>
      </div>

      <section v-else ref="workspace" class="panel comparison-panel">
        <div class="plate-title">
          <h2>{{ copy.comparison }}</h2>
          <strong>{{ comparison.length }} / 4</strong>
        </div>
        <p class="muted">{{ copy.pick }}</p>
        <div class="comparison-picker">
          <label v-for="item in candidates" :key="item.id" class="checkbox">
            <input
              type="checkbox"
              :checked="comparisonIds.includes(item.id)"
              :disabled="comparisonIds.length >= 4 && !comparisonIds.includes(item.id)"
              @change="toggleComparison(item.id, $event.target.checked)"
            />
            {{ item.name }}
          </label>
        </div>
        <p v-if="!candidates.length">{{ copy.chooseTrial }}</p>
        <template v-if="comparison.length >= 2">
          <p class="muted">{{ copy.compareNote }}</p>
          <p v-if="differing.length" class="notice">
            {{ copy.different }} · {{ differing.join(" · ") }}
          </p>
          <p v-if="comparisonsPending" class="notice">{{ copy.draftNote }}</p>
          <div class="table-scroll">
            <table class="data-table comparison-table">
              <caption class="sr-only">
                {{
                  copy.comparison
                }}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{{ copy.layout }}</th>
                  <th v-for="item in comparison" :key="item.id" scope="col">
                    <PlateGrid preview :layout="item.layout" :copy="copy" />
                    <span>{{ item.name }}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="[key, read] in comparisonRows"
                  :key="key"
                  :class="{ 'key-metric': ['treatmentMs', 'residualMs'].includes(key) }"
                >
                  <th scope="row">{{ copy[key] }}</th>
                  <td v-for="item in comparison" :key="item.id">{{ metricDisplay(read(item)) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <section v-if="comparison.some((item) => !item.result.error)" class="ms-section">
            <h3>{{ copy.treatmentMs }} / {{ copy.residualMs }}</h3>
            <div v-for="item in comparison" :key="item.id" class="ms-pair">
              <strong>{{ item.name }}</strong>
              <div v-for="key in ['treatment', 'residual']" :key="key" class="ms-row">
                <span>{{ copy[key + "Ms"] }}</span>
                <div class="bar-track" aria-hidden="true">
                  <div
                    :class="key"
                    :style="{
                      width:
                        (msMax && Number.isFinite(metric(key, 'ms')(item))
                          ? (100 * metric(key, 'ms')(item)) / msMax
                          : 0) + '%',
                    }"
                  ></div>
                </div>
                <span>{{ formatNumber(metric(key, "ms")(item)) }}</span>
              </div>
            </div>
          </section>
          <div class="full-results">
            <details v-for="item in comparison" :key="item.id">
              <summary>{{ item.name }} · {{ copy.details }}</summary>
              <PlateAnovaTable :result="item.result" :copy="copy" />
            </details>
          </div>
        </template>
      </section>

      <details class="panel export-panel">
        <summary>{{ copy.exports }}</summary>
        <div class="toolbar">
          <button type="button" :disabled="!layout" @click="exportCsv('raw')">
            {{ copy.rawCsv }}
          </button>
          <button type="button" :disabled="!layout" @click="exportCsv('mapping')">
            {{ copy.mapCsv }}
          </button>
          <button type="button" :disabled="!layout || pending" @click="exportCsv('anova')">
            {{ copy.anovaCsv }}
          </button>
          <button type="button" :disabled="comparison.length < 2 || comparisonsPending" @click="exportCsv('comparison')">
            {{ copy.comparisonCsv }}
          </button>
          <button
            type="button"
            @click="
              download('plate-workspace.json', JSON.stringify(project, null, 2), 'application/json')
            "
          >
            {{ copy.projectExport }}
          </button>
          <label class="file-control">{{ copy.projectImport
          }}<input type="file" accept=".json,application/json" @change="importProject" /></label>
          <button v-if="canRemove" type="button" @click="removeRecord">
            {{ copy[isExperiment ? "remove" : "removeLayout"] }}
          </button>
        </div>
      </details>
    </main>
  </div>
</template>

<style scoped>
.plate-page {
  --topbar-sticky-height: 48px;
}
.mobile-header {
  display: none;
}
.plate-main {
  display: grid;
  gap: 14px;
  width: min(var(--bc-content-max), calc(100% - var(--bc-container-inline, 48px)));
  margin-inline: auto;
  padding-block: 64px 40px;
}
.heading,
.navigation,
.context,
.plate-title,
.toolbar,
.plate-metadata {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.heading,
.navigation,
.plate-title {
  justify-content: space-between;
}
h1 {
  font-size: clamp(1.5rem, 2.25vw, 2.1rem);
  line-height: 1.15;
  margin: 0;
}
h2,
h3,
p {
  margin: 0;
}
h2 {
  font-size: 1.1rem;
}
h3 {
  font-size: 0.95rem;
}
.muted,
.mode-note,
small {
  color: var(--bc-text-secondary);
}
.mode-note {
  max-width: 86ch;
  font-size: 0.875rem;
}
.workspace {
  display: grid;
  gap: 14px;
  min-width: 0;
}
.workbench {
  display: grid;
  grid-template-columns: minmax(220px, 280px) minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}
.sidebar,
.plate-panel,
.result-panel,
.comparison-panel,
.export-panel {
  min-width: 0;
  padding: clamp(12px, 2vw, 22px);
}
.sidebar,
.sidebar-content,
.subsection,
.plate-panel,
.result-panel,
.comparison-panel,
.edit-panel {
  display: grid;
  gap: 12px;
}
.sidebar-content {
  padding-top: 14px;
}
.subsection {
  border-top: 1px solid var(--bc-border-subtle);
  padding-top: 12px;
}
.subsection[open] > :not(summary) {
  margin-top: 8px;
}
summary {
  cursor: pointer;
  font-weight: 600;
}
details[open] > summary {
  margin-bottom: 8px;
}
.plate-main :is(button, select, input:not([type="checkbox"], [type="file"]), textarea) {
  font: inherit;
}
.plate-main
  :is(
    select,
    input:not([type="checkbox"], [type="file"]),
    textarea,
    button:not(.text-button),
    .file-control
  ) {
  color: var(--bc-text-primary);
}
.plate-main :is(select, input:not([type="checkbox"], [type="file"]), textarea),
.plate-main button:not(.text-button),
.file-control {
  padding: 0.4rem 0.62rem;
  border: 1px solid var(--bc-border-subtle);
  border-radius: 6px;
  background: var(--bc-bg-surface-solid);
  min-width: 0;
  max-width: 100%;
}
.plate-main :is(button, .file-control, select) {
  cursor: pointer;
}
.plate-main button:disabled {
  opacity: 0.55;
  cursor: default;
}
.plate-main :is(button, select, input, textarea, summary, .file-control):focus-visible,
.file-control:focus-within {
  outline: 2px solid var(--bc-accent);
  outline-offset: 2px;
}
.plate-main button:not(:disabled):hover,
.file-control:hover {
  border-color: var(--bc-accent);
}
.plate-main :is(button[aria-pressed="true"], button[aria-current="page"], button.primary) {
  border-color: var(--bc-accent-border);
  background: var(--bc-bg-selected);
}
.plate-main .text-button {
  color: var(--bc-accent);
  background: transparent;
  padding: 0;
  border: 0;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.segmented {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
}
.template-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.plate-main .template {
  display: grid;
  align-content: start;
  text-align: left;
  font-size: 0.75rem;
  gap: 4px;
  padding: 8px;
}
.template strong {
  line-height: 1.2;
}
.template small {
  font-size: inherit;
}
.field-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
label:not(.checkbox, .file-control) {
  display: grid;
  gap: 4px;
  font-size: 0.82rem;
  font-weight: 500;
  min-width: 0;
}
.plate-main label.inline-field {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
}
.inline-field select {
  max-width: min(200px, 100%);
}
.layer-bar {
  padding-bottom: 9px;
  border-bottom: 1px solid var(--bc-border-subtle);
}
.plate-metadata {
  font-size: 0.82rem;
}
.model-control {
  min-width: 118px;
}
.well-detail {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 20px;
  margin: 0;
  padding: 10px 12px;
  font-size: 0.83rem;
  background: var(--bc-bg-surface-elevated);
  border-radius: 6px;
}
.well-detail dt {
  color: var(--bc-text-secondary);
}
.well-detail dd {
  margin: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.edit-panel {
  border-top: 1px solid var(--bc-border-subtle);
  padding-top: 12px;
}
.edit-row {
  display: flex;
  align-items: end;
  gap: 7px;
  flex-wrap: wrap;
}
.edit-row input {
  width: 130px;
}
.edit-row select {
  max-width: 180px;
}
.checkbox {
  display: flex;
  align-items: start;
  gap: 0.45rem;
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
.checkbox input {
  accent-color: var(--bc-accent);
  margin-top: 0.25em;
}
.data-sidebar textarea {
  width: 100%;
  min-height: 140px;
  resize: vertical;
  font-family: ui-monospace, monospace;
  font-size: 0.8rem;
  tab-size: 5;
}
.notice,
.demo-marker {
  padding: 6px 10px;
  background: var(--bc-bg-selected);
  border-left: 2px solid var(--bc-accent);
  font-size: 0.875rem;
}
.table-scroll {
  overflow-x: auto;
}
.data-table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}
.data-table :is(th, td) {
  padding: 0.5rem 0.65rem;
  border-bottom: 1px solid var(--bc-border-subtle);
  text-align: right;
}
.data-table th:first-child {
  text-align: left;
}
.comparison-picker {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  max-height: 150px;
  overflow: auto;
}
.comparison-table th:not(:first-child) {
  min-width: 142px;
}
.comparison-table th span {
  display: block;
  margin-top: 6px;
  overflow-wrap: anywhere;
}
.comparison-table th .plate-mini {
  max-width: 164px;
  margin-left: auto;
}
.key-metric {
  background: var(--bc-bg-surface-elevated);
}
.ms-section {
  display: grid;
  gap: 12px;
  padding-block: 12px;
  border-bottom: 1px solid var(--bc-border-subtle);
}
.ms-pair {
  display: grid;
  gap: 4px;
  font-variant-numeric: tabular-nums;
}
.ms-row {
  display: grid;
  grid-template-columns: 108px minmax(40px, 1fr) minmax(82px, auto);
  align-items: center;
  gap: 8px;
  font-size: 0.8rem;
}
.bar-track {
  height: 8px;
  background: var(--bc-bg-surface-elevated);
}
.bar-track div {
  height: 100%;
  background: var(--bc-accent);
}
.bar-track .residual {
  opacity: 0.52;
}
.full-results {
  display: grid;
  gap: 8px;
}
.full-results details {
  border: 1px solid var(--bc-border-subtle);
  border-radius: 6px;
  padding: 10px;
}
.file-control {
  position: relative;
  overflow: hidden;
}
.file-control input {
  position: absolute;
  inset: 0;
  opacity: 0;
  width: 100%;
  cursor: pointer;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  clip-path: inset(50%);
  white-space: nowrap;
  overflow: hidden;
}
@media (max-width: 860px) {
  .workbench {
    grid-template-columns: minmax(0, 1fr);
  }
  .template-list {
    grid-template-columns: repeat(auto-fit, minmax(106px, 1fr));
  }
}
@media (max-width: 767px) {
  .desktop-header {
    display: none;
  }
  .mobile-header {
    --mobile-header-bleed: 0px;
    --mobile-header-bleed-negative: 0px;
    display: grid;
  }
  .plate-main {
    width: calc(100% - 24px);
    padding-block: 0 28px;
    gap: 10px;
  }
  .heading {
    align-items: start;
  }
  .context {
    width: 100%;
  }
}
</style>
