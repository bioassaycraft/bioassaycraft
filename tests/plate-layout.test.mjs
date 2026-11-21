import { describe, expect, it } from "vitest";
import {
  capacityError,
  createLayout,
  editMapping,
  emptyResponses,
  parsePlate,
  randomizeLayout,
  rectangle,
  summarizeLayout,
  toCsv,
  wells,
} from "../src/lib/statistics/plate-layout.js";
import {
  createTrial,
  createWorkspace,
  parseWorkspace,
} from "../src/lib/statistics/plate-workspace.js";

const layoutFor = (kind, options) => createLayout(kind, kind, kind, options);
const wellAt = (layout, name) => layout.mapping[wells.indexOf(name)];
const label = (i) => "T" + String(i + 1).padStart(2, "0");

describe("plate layout", () => {
  it("preserves blank cells, trailing fields, and Excel CRLF and scientific notation", () => {
    const matrix = Array.from({ length: 8 }, () => Array(12).fill(""));
    matrix[0][0] = "1";
    matrix[0][11] = "2e-3";
    matrix[1][0] = "-.2";
    matrix[7][11] = "0";
    const paste = matrix.map((row) => row.join("\t")).join("\r\n") + "\r\n";
    const { values } = parsePlate(paste);
    expect(values).toHaveLength(96);
    expect([values[0], values[1], values[11], values[12], values[95]]).toEqual([
      1,
      null,
      0.002,
      -0.2,
      0,
    ]);
    for (const token of ["1e999", "0x10"]) {
      expect(parsePlate(paste.replace("2e-3", token))).toEqual({
        error: "invalidValue",
        well: "A12",
      });
    }
    expect(parsePlate(paste.replace("\t2e-3", ""))).toEqual({ error: "columnCount", row: "A" });
    expect(parsePlate("1\t2")).toEqual({ error: "rowCount" });
  });

  it.each([
    ["adjacent", 24, 2, 48, 0],
    ["quadrant", 24, 2, 48, 2],
    ["twoBlock", 10, 6, 60, 2],
    ["random", 5, 4, 20, 0],
  ])("assigns the exact dimensions of %s", (kind, treatments, replicates, count, blocks) => {
    const layout = layoutFor(kind);
    const used = layout.mapping.filter((well) => well.treatment);
    expect(Object.keys(layout.treatments)).toHaveLength(treatments);
    expect(used).toHaveLength(count);
    expect(new Set(used.map(({ block }) => block).filter(Boolean)).size).toBe(blocks);
    for (const id of Object.keys(layout.treatments)) {
      expect(
        used
          .filter(({ treatment }) => treatment === id)
          .map(({ replicate }) => replicate)
          .sort(),
      ).toEqual(Array.from({ length: replicates }, (_, i) => i + 1));
    }
    expect(
      layout.mapping
        .filter((well) => !well.treatment)
        .every((well) => !well.block && !well.replicate),
    ).toBe(true);
  });

  it("maps all adjacent, quadrant and reversed two-block coordinates", () => {
    const adjacent = layoutFor("adjacent");
    const quadrant = layoutFor("quadrant");
    const twoBlock = layoutFor("twoBlock");
    for (let i = 0; i < 24; i++) {
      for (let r = 0; r < 2; r++) {
        const a = "ABCD"[Math.floor(i / 12) * 2 + r] + ((i % 12) + 1);
        const q = "ABCDEFGH"[(i % 4) + r * 4] + (Math.floor(i / 4) + 1 + r * 6);
        expect(wellAt(adjacent, a)).toMatchObject({
          treatment: label(i),
          replicate: r + 1,
          block: null,
        });
        expect(wellAt(quadrant, q)).toMatchObject({
          treatment: label(i),
          replicate: r + 1,
          block: "B" + (r + 1),
        });
      }
    }
    for (let i = 0; i < 10; i++) {
      for (let r = 0; r < 6; r++) {
        const well = "ABCDEF"[r] + (r < 3 ? i + 1 : 10 - i);
        expect(wellAt(twoBlock, well)).toMatchObject({
          treatment: label(i),
          replicate: r + 1,
          block: r < 3 ? "B1" : "B2",
        });
      }
    }
  });

  it("randomizes deterministically, preserves assignment pairs and locks, and skips excluded wells", () => {
    const layout = layoutFor("random", { seed: "training" });
    const lock = layout.mapping.findIndex(({ treatment }) => treatment);
    const skipped = layout.mapping.findIndex(({ treatment }, i) => treatment && i !== lock);
    const edited = editMapping(
      editMapping(layout, [lock], "locked", true),
      [skipped],
      "excluded",
      true,
    );
    const next = randomizeLayout(edited, "replay");
    expect(randomizeLayout(next, "replay")).toEqual(next);
    expect(next.mapping[lock]).toEqual(edited.mapping[lock]);
    expect(next.mapping[skipped]).toMatchObject({ excluded: true, treatment: null });
    const signature = (scheme) =>
      scheme.mapping
        .filter(({ treatment }) => treatment)
        .map(({ treatment, replicate }) => treatment + "/" + replicate)
        .sort();
    expect(signature(next)).toEqual(signature(layout));
    expect(randomizeLayout(edited, "another").mapping).not.toEqual(next.mapping);
    expect(() =>
      randomizeLayout(
        editMapping(
          edited,
          wells.map((_, i) => i),
          "excluded",
          true,
        ),
        "train",
      ),
    ).toThrow("capacity");
  });

  it("validates custom capacity and edits attributes independently without mutating snapshots", () => {
    expect(capacityError(10, 10)).toBe("capacity");
    expect(capacityError(1.5, 1)).toBe("positiveCounts");
    expect(layoutFor("custom", { treatments: 96, replicates: 1 }).mapping.at(-1).treatment).toBe(
      "T96",
    );
    const original = layoutFor("quadrant");
    expect(rectangle(27, 13).map((i) => wells[i])).toEqual(["B2", "B3", "B4", "C2", "C3", "C4"]);
    const fill = editMapping(original, [0, 1], "treatment", "T02");
    expect(fill.mapping[0]).toMatchObject({ treatment: "T02", replicate: 3, block: "B1" });
    const block = editMapping(fill, [0], "block", "Zone A");
    expect(block.mapping[0]).toMatchObject({ treatment: "T02", replicate: 3, block: "Zone A" });
    expect(original.mapping[0]).toMatchObject({ treatment: "T01", replicate: 1, block: "B1" });
    expect(editMapping(block, [0], "treatment", null).mapping[0]).toMatchObject({
      treatment: null,
      replicate: null,
      block: "Zone A",
    });
  });

  it("round-trips a multi-trial workspace with independent readings and mappings", () => {
    const project = createWorkspace({ adjacent: "A", quadrant: "Q", twoBlock: "B", random: "R" });
    const layout = project.layouts[0];
    const a = createTrial("a", "Trial A", layout);
    const b = createTrial("b", "Trial B", layout);
    a.responses[0] = 7;
    b.responses[0] = 21;
    a.layout = editMapping(a.layout, [0], "block", "single");
    project.trials.push(a, b);
    expect(b.layout.mapping[0].block).toBeNull();
    expect(project.uniformity[0]).toBeNull();
    expect(layout.mapping[0].block).toBeNull();
    const restored = parseWorkspace(JSON.stringify(project));
    expect(restored).toEqual(project);
    expect(restored.trials.map((trial) => summarizeLayout(trial.responses, trial.layout))).toEqual(
      project.trials.map((trial) => summarizeLayout(trial.responses, trial.layout)),
    );
    expect(() => parseWorkspace(JSON.stringify({ ...project, trials: [a, a] }))).toThrow(
      "invalidWorkspace",
    );
    expect(() => parseWorkspace(JSON.stringify({ version: 1 }))).toThrow("invalidWorkspace");
    expect(() =>
      parseWorkspace(JSON.stringify({ ...project, trials: [{ ...a, responses: [1] }] })),
    ).toThrow("invalidWorkspace");
  });

  it("escapes CSV fields and prevents formula injection in imported identifiers and names", () => {
    expect(
      toCsv([
        ["Well", "Response"],
        ["A1", -2],
        ["A2", "=1+1"],
        ["A3", 'label, "quoted"'],
      ]),
    ).toBe('\uFEFF"Well","Response"\r\n"A1",-2\r\n"A2","\'=1+1"\r\n"A3","label, ""quoted"""');
  });
});

describe("plate ANOVA", () => {
  // SciPy 1.15.3 stats.f_oneway and direct sums of squares.
  it("matches a SciPy unbalanced one-way reference with missing readings", () => {
    const layout = layoutFor("custom", { treatments: 3, replicates: 5 });
    const values = emptyResponses();
    [7, 9, 8, 10, null, 12, 10, 14, null, null, 4, 3, 8, 7, 6].forEach((y, i) => {
      values[i] = y;
    });
    const result = summarizeLayout(values, layout);
    expect(result.n).toBe(12);
    expect(result.anova.map(({ df }) => df)).toEqual([2, 9, 11]);
    expect(result.anova[0].ss).toBeCloseTo(77.46666666666667, 12);
    expect(result.anova[0].ms).toBeCloseTo(38.73333333333333, 12);
    expect(result.anova[0].f).toBeCloseTo(11.543046357615893, 12);
    expect(result.anova[0].p).toBeCloseTo(0.0032784271606660573, 14);
    expect(result.anova[1].ss).toBeCloseTo(30.2, 12);
    expect(result.anova[2].ss).toBeCloseTo(107.66666666666667, 12);
    expect(result.pooledSd).toBeCloseTo(Math.sqrt(30.2 / 9), 12);
    expect(result.groups.map(({ n, mean }) => [n, mean])).toEqual([
      [4, 8.5],
      [3, 12],
      [5, 5.6],
    ]);
    expect(result.residuals.slice(0, 5)).toEqual([-1.5, 0.5, -0.5, 1.5, null]);
    expect(summarizeLayout(values, layout, { inference: false }).anova[0]).toMatchObject({
      f: null,
      p: null,
    });
  });

  // SciPy linalg.lstsq on full and reduced dummy-coded designs, stats.f.sf on the resulting F ratios.
  it.each([
    [
      "quadrant",
      1,
      [
        [23, 806.2757888798457, 35.05546908173242, 64.28883180226728, 8.010948123975338e-16],
        [1, 34.79604968334209, 34.79604968334209, 63.81307807521041, 4.398134102405195e-8],
        [23, 12.5414596326731, 0.5452808535944825],
        [47, 853.6132981958608],
      ],
    ],
    [
      "twoBlock",
      3,
      [
        [9, 176.147941479645, 19.571993497738333, 32.856921420168675, 8.870914607501344e-18],
        [1, 41.86880406058274, 41.86880406058274, 70.28819037437216, 4.9761848661762984e-11],
        [49, 29.18799570797571, 0.5956733817954226],
        [59, 247.20474124820345],
      ],
    ],
  ])("matches SciPy balanced additive ANOVA for %s", (kind, reps, expected) => {
    const layout = layoutFor(kind);
    const values = layout.mapping.map(({ treatment, block, replicate }) => {
      if (!treatment) return null;
      const t = Number(treatment.slice(1)) - 1;
      const b = Number(block.slice(1)) - 1;
      const r = (replicate - 1) % reps;
      return 0.6 * t + 1.7 * b + Math.sin((t + 1) * (b + 1) + 2.5 * r);
    });
    const result = summarizeLayout(values, layout);
    expect(result.anova.map(({ key }) => key)).toEqual(["treatment", "block", "residual", "total"]);
    for (const [i, [df, ss, ms, f, p]] of expected.entries()) {
      const row = result.anova[i];
      expect(row.df).toBe(df);
      expect(row.ss).toBeCloseTo(ss, 9);
      if (ms !== undefined) expect(row.ms).toBeCloseTo(ms, 9);
      if (f !== undefined) {
        expect(row.f).toBeCloseTo(f, 9);
        expect(row.p / p).toBeCloseTo(1, 10);
      }
    }
    expect(result.residuals.filter(Number.isFinite).reduce((sum, r) => sum + r * r, 0)).toBeCloseTo(
      result.anova[2].ss,
      11,
    );
    values[0] = null;
    expect(summarizeLayout(values, layout)).toMatchObject({ error: "unbalanced", anova: [] });
  });

  it("diagnoses absent blocks, complete confounding, no residual DF, and no data", () => {
    const layout = layoutFor("custom", { treatments: 2, replicates: 2 });
    const values = [1, 2, 3, 4, ...emptyResponses().slice(4)];
    const blocked = { ...layout, model: "blocked" };
    expect(summarizeLayout(values, blocked).error).toBe("missingBlock");
    const single = editMapping(blocked, [0, 1, 2, 3], "block", "B1");
    expect(summarizeLayout(values, single).error).toBe("fewBlocks");
    const confounded = editMapping(single, [2, 3], "block", "B2");
    expect(summarizeLayout(values, confounded)).toMatchObject({ error: "confounded", anova: [] });
    expect(summarizeLayout([1, null, 3, null], layout).error).toBe("noResidualDf");
    expect(summarizeLayout([], layout).error).toBe("noData");
  });

  it("retains F and p when squared response units overflow", () => {
    const layout = layoutFor("custom", { treatments: 2, replicates: 3 });
    const values = [1, 2, 3, 5, 6, 7];
    const base = summarizeLayout(values, layout).anova[0];
    const wide = summarizeLayout(
      values.map((y) => y * 1e200),
      layout,
    ).anova[0];
    expect(wide.ss).toBe(Infinity);
    expect(wide.f).toBeCloseTo(base.f, 12);
    expect(wide.p).toBeCloseTo(base.p, 12);
  });

  it("handles excluded wells, singleton SD, zero residuals, and near-zero CV", () => {
    const layout = layoutFor("custom", { treatments: 2, replicates: 2 });
    const constant = summarizeLayout([3, 3, 5, 5], layout);
    expect(constant.zeroResidual).toBe(true);
    expect(constant.anova[0]).toMatchObject({ f: null, p: null });
    const zeroMean = summarizeLayout([-1, 1 + 1e-14, 5, 5], layout);
    expect(zeroMean.groups[0].cv).toBeNull();
    const excluded = editMapping(layout, [0], "excluded", true);
    const singleton = summarizeLayout([1e6, 2, 3, 6], excluded);
    expect(singleton.n).toBe(3);
    expect(singleton.groups[0]).toMatchObject({ n: 1, mean: 2, sd: null, cv: null });
    expect(singleton.residuals[0]).toBeNull();
  });
});
