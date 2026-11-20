import { shuffle } from "d3";
import { mean, sampleStandardDeviation } from "../ci/statistics.ts";
import { fUpperTail } from "./f-distribution.js";

export const rows = "ABCDEFGH".split("");
export const columns = Array.from({ length: 12 }, (_, index) => index + 1);
export const wells = rows.flatMap((row) => columns.map((column) => row + column));
export const maxLayoutGroups = 4;
export const templates = ["custom", "rows", "columns", "random"];
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

export function parsePlate(text) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length === 9 && lines.at(-1) === "") lines.pop();
  if (lines.length !== 8) return { error: "rowCount" };

  const values = [];
  for (const [row, line] of lines.entries()) {
    const cells = line.split("\t");
    if (cells.length !== 12) return { error: "columnCount", row: rows[row] };
    for (const cell of cells) {
      const token = cell.trim();
      if (token && (!decimal.test(token) || !Number.isFinite(Number(token)))) {
        return { error: "invalidValue", well: wells[values.length] };
      }
      values.push(token ? Number(token) : null);
    }
  }
  return { values };
}

export function createLayout(template, id, groupCount = 2) {
  if (
    !templates.includes(template) ||
    !Number.isInteger(groupCount) ||
    groupCount < 1 ||
    groupCount > maxLayoutGroups
  ) {
    throw new RangeError("Invalid group count for plate layout template");
  }
  return {
    id,
    name: `Layout ${id}`,
    kind: "hypothetical",
    groups: Array.from({ length: groupCount }, (_, index) => `G${index + 1}`),
    assignments:
      template === "random"
        ? shuffle(wells.map((_, index) => index % groupCount))
        : wells.map((_, index) => {
            const row = Math.floor(index / columns.length);
            const column = index % columns.length;
            if (template === "rows") return Math.floor((row * groupCount) / rows.length);
            if (template === "columns") return Math.floor((column * groupCount) / columns.length);
            return null;
          }),
  };
}

export function snapshotLayout({ id, name, kind, groups, assignments }) {
  return { id, name, kind, groups: [...groups], assignments: [...assignments] };
}

export function readSavedLayouts(json) {
  let layouts;
  try {
    layouts = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(layouts)) return [];
  const ids = new Set();
  return layouts
    .filter((layout) => {
      if (!layout || !Number.isSafeInteger(layout.id) || layout.id < 1 || ids.has(layout.id))
        return false;
      if (typeof layout.name !== "string" || !["actual", "hypothetical"].includes(layout.kind))
        return false;
      const { groups, assignments } = layout;
      if (
        !Array.isArray(groups) ||
        !groups.length ||
        groups.length > wells.length ||
        !groups.every((name) => typeof name === "string")
      )
        return false;
      if (
        !Array.isArray(assignments) ||
        assignments.length !== wells.length ||
        !assignments.every(
          (group) =>
            group === null ||
            group === "excluded" ||
            (Number.isInteger(group) && group >= 0 && group < groups.length),
        )
      )
        return false;
      ids.add(layout.id);
      return true;
    })
    .map(snapshotLayout);
}

export function rectangle(start, end) {
  const row = (index) => Math.floor(index / 12);
  const column = (index) => index % 12;
  return wells.flatMap((_, index) =>
    row(index) >= Math.min(row(start), row(end)) &&
    row(index) <= Math.max(row(start), row(end)) &&
    column(index) >= Math.min(column(start), column(end)) &&
    column(index) <= Math.max(column(start), column(end))
      ? [index]
      : [],
  );
}

function cv(sd, center, scale) {
  return sd === null || center === null || Math.abs(center) <= scale * 1e-12
    ? null
    : (sd / Math.abs(center)) * 100;
}

export function summarizeLayout(values, layout) {
  const samples = layout.groups.map(() => []);
  values.forEach((value, index) => {
    const group = layout.assignments[index];
    if (value !== null && Number.isInteger(group)) samples[group].push(value);
  });

  const included = samples.flat();
  const magnitude = Math.max(0, ...included.map(Math.abs));
  // Rescale extreme readings before squaring and restore units for reporting.
  const scale = magnitude && (magnitude < 1e-140 || magnitude > 1e140) ? magnitude : 1;
  const origin = included[0] / scale;
  const groups = samples.map((sample, index) => {
    const scaled = sample.map((value) => value / scale);
    const n = sample.length;
    const offsets = scaled.map((value) => value - scaled[0]);
    const meanOffset = n ? mean(offsets) : null;
    const center = n ? scaled[0] + meanOffset : null;
    const sd = n > 1 ? sampleStandardDeviation(offsets) : null;
    return {
      id: index + 1,
      name: layout.groups[index],
      n,
      mean: center,
      centeredMean: n ? scaled[0] - origin + meanOffset : null,
      sd,
      cv: cv(sd, center, Math.max(0, ...scaled.map(Math.abs))),
    };
  });

  const observed = groups.filter(({ n }) => n > 0);
  const n = included.length;
  const centeredGrandMean = n ? mean(included.map((value) => value / scale - origin)) : null;
  const center = n ? origin + centeredGrandMean : null;
  const betweenDf = Math.max(0, observed.length - 1);
  const withinDf = n - observed.length;
  const between = observed.reduce(
    (ss, group) => ss + group.n * (group.centeredMean - centeredGrandMean) ** 2,
    0,
  );
  const within = observed.reduce((ss, group) => ss + (group.sd ?? 0) ** 2 * (group.n - 1), 0);
  const betweenMs = betweenDf ? between / betweenDf : null;
  const withinMs = withinDf ? within / withinDf : null;
  const f = !betweenDf || !withinDf || (!within && !between) ? null : betweenMs / withinMs;
  const p = f === null ? null : fUpperTail(f, betweenDf, withinDf);
  const restore = (value) => (value === null ? null : value * scale);
  const squaredUnits = (value) => restore(restore(value));
  const anova = [
    { key: "between", df: betweenDf, ss: between, ms: betweenMs, f, p },
    { key: "within", df: withinDf, ss: within, ms: withinMs },
    { key: "total", df: n ? n - 1 : null, ss: n ? between + within : null, ms: null },
  ].map((row) => ({ ...row, ss: squaredUnits(row.ss), ms: squaredUnits(row.ms) }));
  const pooledSd = withinMs === null ? null : Math.sqrt(withinMs);
  const means = observed.map(({ centeredMean }) => centeredMean);
  return {
    n,
    groupCount: observed.length,
    hasSingletons: observed.some((group) => group.n === 1),
    zeroResidual: withinDf > 0 && within === 0,
    pooledSd: restore(pooledSd),
    pooledCv: cv(pooledSd, center, magnitude / scale),
    meanRange: means.length > 1 ? restore(Math.max(...means) - Math.min(...means)) : null,
    groups: groups.map(({ id, name, n, mean, sd, cv }) => ({
      id,
      name,
      n,
      mean: restore(mean),
      sd: restore(sd),
      cv,
    })),
    anova,
  };
}

export function toCsv(rows) {
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row
          .map((value) => {
            if (typeof value !== "string") return value ?? "";
            // Protect spreadsheet applications from interpreting user-defined names as formulas.
            const safe =
              /^[\s\uFEFF]*[=+\-@]/u.test(value) || /^[\t\r\n]/.test(value) ? "'" + value : value;
            return '"' + safe.replaceAll('"', '""') + '"';
          })
          .join(","),
      )
      .join("\r\n")
  );
}
