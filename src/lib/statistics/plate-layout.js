import { mean, sampleStandardDeviation } from "../ci/statistics.ts";
import { fUpperTail } from "./f-distribution.js";

export const rows = "ABCDEFGH".split("");
export const columns = Array.from({ length: 12 }, (_, index) => index + 1);
export const wells = rows.flatMap((row) => columns.map((column) => row + column));
export const templates = {
  adjacent: { treatments: 24, replicates: 2, blocks: 0 },
  quadrant: { treatments: 24, replicates: 2, blocks: 2 },
  twoBlock: { treatments: 10, replicates: 6, blocks: 2 },
  random: { treatments: 5, replicates: 4, blocks: 0 },
};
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

export const emptyResponses = () => wells.map(() => null);
const blankWell = () => ({
  treatment: null,
  replicate: null,
  block: null,
  excluded: false,
  locked: false,
});
const treatmentId = (index) => "T" + String(index + 1).padStart(2, "0");

export function capacityError(treatments, replicates, capacity = wells.length) {
  if (![treatments, replicates].every((value) => Number.isInteger(value) && value > 0))
    return "positiveCounts";
  return treatments * replicates > capacity ? "capacity" : null;
}

export function createLayout(kind, id, name, options = {}) {
  const { treatments, replicates } = templates[kind] ?? options;
  const error = capacityError(treatments, replicates);
  if (error) throw new RangeError(error);
  const layout = {
    id,
    name,
    kind,
    seed: String(options.seed ?? "42"),
    model: kind === "quadrant" || kind === "twoBlock" ? "blocked" : "oneWay",
    treatments: Object.fromEntries(
      Array.from({ length: treatments }, (_, i) => [treatmentId(i), treatmentId(i)]),
    ),
    mapping: wells.map(blankWell),
  };

  for (let t = 0; t < treatments; t++) {
    for (let r = 0; r < replicates; r++) {
      let index = t * replicates + r;
      let block = null;
      if (kind === "adjacent") index = (Math.floor(t / 12) * 2 + r) * 12 + (t % 12);
      if (kind === "quadrant") {
        index = ((t % 4) + r * 4) * 12 + Math.floor(t / 4) + r * 6;
        block = "B" + (r + 1);
      }
      if (kind === "twoBlock") {
        index = r * 12 + (r < 3 ? t : 9 - t);
        block = r < 3 ? "B1" : "B2";
      }
      Object.assign(layout.mapping[index], { treatment: treatmentId(t), replicate: r + 1, block });
    }
  }
  return kind === "random" ? randomizeLayout(layout, layout.seed) : layout;
}

export function randomizeLayout(layout, seed) {
  // Hash the text seed and shuffle eligible well indexes with a seeded PRNG.
  let state = 2166136261;
  for (const character of seed) state = Math.imul(state ^ character.codePointAt(0), 16777619);
  const eligible = [];
  const assignments = [];
  layout.mapping.forEach((well, index) => {
    if (well.locked) return;
    if (well.treatment) assignments.push([well.treatment, well.replicate]);
    if (!well.excluded) eligible.push(index);
  });
  if (assignments.length > eligible.length) throw new RangeError("capacity");
  assignments.sort(([a, ar], [b, br]) => a.localeCompare(b, "en") || ar - br);
  for (let i = eligible.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((state / 4294967296) * (i + 1));
    [eligible[i], eligible[j]] = [eligible[j], eligible[i]];
  }
  const mapping = layout.mapping.map((well) =>
    well.locked ? { ...well } : { ...well, treatment: null, replicate: null },
  );
  assignments.forEach(([treatment, replicate], index) => {
    Object.assign(mapping[eligible[index]], { treatment, replicate });
  });
  return { ...layout, seed, mapping };
}

export function editMapping(layout, selection, attribute, value) {
  const selected = new Set(selection);
  const mapping = layout.mapping.map((well, index) => {
    if (!selected.has(index)) return well;
    if (attribute === "treatment") return { ...well, treatment: value, replicate: null };
    return { ...well, [attribute]: value };
  });
  if (attribute === "treatment" && value) {
    const used = new Set(
      mapping.filter((well) => well.treatment === value).map((well) => well.replicate),
    );
    let replicate = 1;
    for (const index of selected) {
      while (used.has(replicate)) replicate++;
      mapping[index].replicate = replicate++;
    }
  }
  return { ...layout, mapping };
}

function cellsAreConnected(observations, treatments, blocks) {
  const reached = new Set([treatments[0]]);
  const reachedBlocks = new Set();
  let size;
  do {
    size = reached.size + reachedBlocks.size;
    for (const { treatment, block } of observations) {
      if (reached.has(treatment)) reachedBlocks.add(block);
      if (reachedBlocks.has(block)) reached.add(treatment);
    }
  } while (size !== reached.size + reachedBlocks.size);
  return reached.size === treatments.length && reachedBlocks.size === blocks.length;
}

export function summarizeLayout(values, layout, { inference = true } = {}) {
  const observations = layout.mapping.flatMap((well, index) =>
    well.treatment && !well.excluded && Number.isFinite(values[index])
      ? [{ ...well, index, y: values[index] }]
      : [],
  );
  const treatments = [...new Set(observations.map(({ treatment }) => treatment))];
  const blocks = [...new Set(observations.map(({ block }) => block))];
  const n = observations.length;
  const magnitude = Math.max(0, ...observations.map(({ y }) => Math.abs(y)));
  const scale = magnitude && (magnitude > 1e140 || magnitude < 1e-140) ? magnitude : 1;
  const origin = (observations[0]?.y ?? 0) / scale;
  for (const entry of observations) entry.z = entry.y / scale - origin;
  const grand = n ? mean(observations.map(({ z }) => z)) : 0;
  const treatmentMeans = new Map();
  const groups = Object.entries(layout.treatments).map(([id, name]) => {
    const sample = observations.filter(({ treatment }) => treatment === id);
    const centered = sample.map(({ z }) => z);
    const center = sample.length ? mean(centered) : null;
    treatmentMeans.set(id, center);
    const sd = sample.length > 1 ? sampleStandardDeviation(centered) : null;
    return {
      id,
      name,
      n: sample.length,
      mean: center === null ? null : (origin + center) * scale,
      sd: sd === null ? null : sd * scale,
      cv:
        center === null
          ? null
          : cv(sd, origin + center, Math.max(...sample.map(({ y }) => Math.abs(y) / scale))),
    };
  });
  const result = {
    n,
    groups,
    includedWells: observations.map(({ index }) => wells[index]),
    model: layout.model,
    inference,
    anova: [],
    residuals: emptyResponses(),
    pooledSd: null,
    error: null,
    zeroResidual: false,
  };
  const fail = (error) => ({ ...result, error });
  if (!n) return fail("noData");
  if (treatments.length < 2) return fail("fewTreatments");

  const blocked = layout.model === "blocked";
  const blockMeans = new Map();
  if (blocked) {
    if (blocks.includes(null)) return fail("missingBlock");
    if (blocks.length < 2) return fail("fewBlocks");
    if (!cellsAreConnected(observations, treatments, blocks)) return fail("confounded");
    const counts = treatments.flatMap((treatment) =>
      blocks.map(
        (block) =>
          observations.filter((entry) => entry.treatment === treatment && entry.block === block)
            .length,
      ),
    );
    if (counts.some((count) => count === 0 || count !== counts[0])) return fail("unbalanced");
    for (const block of blocks) {
      blockMeans.set(
        block,
        mean(observations.filter((entry) => entry.block === block).map(({ z }) => z)),
      );
    }
  }

  const treatmentDf = treatments.length - 1;
  const blockDf = blocked ? blocks.length - 1 : 0;
  const residualDf = n - 1 - treatmentDf - blockDf;
  if (residualDf < 1) return fail("noResidualDf");

  let treatmentSs = 0;
  let blockSs = 0;
  let residualSs = 0;
  let totalSs = 0;
  for (const { index, z, treatment, block } of observations) {
    const t = treatmentMeans.get(treatment);
    const b = blocked ? blockMeans.get(block) - grand : 0;
    const residual = z - t - b;
    treatmentSs += (t - grand) ** 2;
    blockSs += b ** 2;
    residualSs += residual ** 2;
    totalSs += (z - grand) ** 2;
    result.residuals[index] = residual * scale;
  }
  // Remove floating-point noise when the additive fit is exact.
  if (residualSs <= totalSs * (8 * Number.EPSILON) ** 2) {
    residualSs = 0;
    result.residuals = result.residuals.map((value) => (value === null ? null : 0));
  }
  const residualMs = residualSs / residualDf;
  result.zeroResidual = residualMs === 0;
  result.pooledSd = Math.sqrt(residualMs) * scale;
  const row = (key, df, ss, test = false) => {
    const ms = key === "total" ? null : ss / df;
    const f = test && inference && residualMs > 0 ? ms / residualMs : null;
    return {
      key,
      df,
      ss: ss * scale * scale,
      ms: ms === null ? null : ms * scale * scale,
      f,
      p: f === null ? null : fUpperTail(f, df, residualDf),
    };
  };
  result.anova = [
    row("treatment", treatmentDf, treatmentSs, true),
    ...(blocked ? [row("block", blockDf, blockSs, true)] : []),
    row("residual", residualDf, residualSs),
    row("total", n - 1, totalSs),
  ];
  return result;
}
