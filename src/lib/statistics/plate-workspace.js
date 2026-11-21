import { createLayout, emptyResponses, wells } from "./plate-layout.js";

export const storageKey = "bioassaycraft.plate-workspace.v2";
export const legacyKey = "bioassaycraft.plate-layouts.v1";
export const MAX_RECORDS = 96;

export function createWorkspace(names) {
  return {
    version: 2,
    mode: "uniformity",
    uniformity: emptyResponses(),
    simulated: false,
    trials: [],
    layouts: ["adjacent", "quadrant", "twoBlock", "random"].map((kind) =>
      createLayout(kind, kind, names[kind]),
    ),
  };
}

export function createTrial(id, name, layout) {
  return {
    id,
    name,
    layoutId: layout.id,
    layout: JSON.parse(JSON.stringify(layout)),
    responses: emptyResponses(),
    independent: false,
  };
}

const string = (value) => typeof value === "string" && value.length > 0 && value.length <= 120;
const optionalString = (value) => value === null || string(value);
const plate = (value) => Array.isArray(value) && value.length === wells.length;
const responses = (value) => plate(value) && value.every((y) => y === null || Number.isFinite(y));
const unique = (records) => new Set(records.map(({ id }) => id)).size === records.length;
const plain = (value) => !!value && typeof value === "object" && !Array.isArray(value);

function validLayout(layout) {
  return (
    plain(layout) &&
    string(layout.id) &&
    string(layout.name) &&
    typeof layout.seed === "string" &&
    layout.seed.length <= 120 &&
    ["adjacent", "quadrant", "twoBlock", "random", "custom"].includes(layout.kind) &&
    ["blocked", "oneWay"].includes(layout.model) &&
    plain(layout.treatments) &&
    Object.keys(layout.treatments).length <= wells.length &&
    Object.entries(layout.treatments).every(([id, name]) => /^T\d{2}$/.test(id) && string(name)) &&
    plate(layout.mapping) &&
    layout.mapping.every(
      (well) =>
        plain(well) &&
        (well.treatment === null ||
          (typeof well.treatment === "string" &&
            Object.hasOwn(layout.treatments, well.treatment))) &&
        (well.replicate === null ||
          (well.treatment !== null &&
            Number.isSafeInteger(well.replicate) &&
            well.replicate > 0)) &&
        optionalString(well.block) &&
        typeof well.excluded === "boolean" &&
        typeof well.locked === "boolean",
    )
  );
}

export function parseWorkspace(text) {
  const project = JSON.parse(text);
  if (
    project?.version !== 2 ||
    !["uniformity", "experiment"].includes(project.mode) ||
    !responses(project.uniformity) ||
    typeof project.simulated !== "boolean" ||
    !Array.isArray(project.layouts) ||
    !project.layouts.length ||
    project.layouts.length > MAX_RECORDS ||
    !project.layouts.every(validLayout) ||
    !unique(project.layouts) ||
    !Array.isArray(project.trials) ||
    project.trials.length > MAX_RECORDS ||
    !project.trials.every(
      (trial) =>
        plain(trial) &&
        string(trial.id) &&
        string(trial.name) &&
        typeof trial.independent === "boolean" &&
        project.layouts.some(({ id }) => id === trial.layoutId) &&
        validLayout(trial.layout) &&
        trial.layout.id === trial.layoutId &&
        responses(trial.responses),
    ) ||
    !unique(project.trials)
  )
    throw new TypeError("invalidWorkspace");
  return project;
}
