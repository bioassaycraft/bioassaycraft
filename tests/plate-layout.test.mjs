import { describe, expect, it } from "vitest";
import {
  createLayout,
  parsePlate,
  maxLayoutGroups,
  templates,
  readSavedLayouts,
  rectangle,
  snapshotLayout,
  summarizeLayout,
  toCsv,
  wells,
} from "../src/lib/statistics/plate-layout.js";

function fixture(samples) {
  const layout = createLayout("custom", 1);
  layout.groups = samples.map((_, index) => `G${index + 1}`);
  const values = wells.map(() => null);
  let index = 0;
  samples.forEach((sample, group) => {
    for (const value of sample) {
      values[index] = value;
      layout.assignments[index++] = group;
    }
  });
  return { values, layout };
}

describe("plate layout", () => {
  it("preserves empty cells, edge columns and Excel CRLF", () => {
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
    expect(parsePlate(paste.replace("2e-3", "1e999"))).toEqual({
      error: "invalidValue",
      well: "A12",
    });
    expect(parsePlate(paste.replace("2e-3", "0x10"))).toEqual({
      error: "invalidValue",
      well: "A12",
    });
    expect(parsePlate(paste.replace("\t2e-3", ""))).toEqual({ error: "columnCount", row: "A" });
    expect(parsePlate("1\t2")).toEqual({ error: "rowCount" });
  });

  it("builds independent mappings and a rectangular well selection", () => {
    const byRow = createLayout("rows", 1);
    const byColumn = createLayout("columns", 2);
    expect([0, 1, 12, 13, 95].map((index) => byRow.assignments[index])).toEqual([0, 0, 0, 0, 1]);
    expect([0, 1, 12, 13, 95].map((index) => byColumn.assignments[index])).toEqual([0, 0, 0, 0, 1]);
    byRow.assignments[0] = "excluded";
    expect(byColumn.assignments[0]).toBe(0);
    expect(rectangle(27, 13).map((index) => wells[index])).toEqual([
      "B2",
      "B3",
      "B4",
      "C2",
      "C3",
      "C4",
    ]);
  });

  it("uses the selected count for each template", () => {
    expect(createLayout("rows", 1, 3).assignments.filter((_, i) => i % 12 === 0)).toEqual([
      0, 0, 0, 1, 1, 1, 2, 2,
    ]);
    expect(createLayout("columns", 2, 4).assignments.slice(0, 12)).toEqual([
      0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3,
    ]);
    const custom = createLayout("custom", 4, 4);
    expect(custom.groups).toHaveLength(4);
    expect(custom.assignments.every((group) => group === null)).toBe(true);
    for (const template of templates) {
      expect(() => createLayout(template, 5, maxLayoutGroups + 1)).toThrow(RangeError);
    }
  });

  it("randomly shuffles a balanced set of assignments", () => {
    const random = createLayout("random", 1, 4);
    const counts = random.groups.map(
      (_, group) => random.assignments.filter((assignment) => assignment === group).length,
    );
    expect(random.assignments).toHaveLength(96);
    expect(counts.sort((a, b) => a - b)).toEqual([24, 24, 24, 24]);
    expect(createLayout("random", 3, 4).assignments).not.toEqual(random.assignments);
    expect(readSavedLayouts(JSON.stringify([random]))[0].assignments).toEqual(random.assignments);
  });

  it("saves an independent layout snapshot with only layout metadata", () => {
    const draft = createLayout("rows", 1, 3);
    const saved = snapshotLayout({ ...draft, readings: [8] });
    draft.groups[0] = "new name";
    draft.assignments[0] = "excluded";

    const invalid = { ...saved, id: 2, assignments: [0] };
    const restored = readSavedLayouts(JSON.stringify([saved, invalid, saved]));
    expect(restored).toEqual([saved]);
    expect(restored[0]).not.toHaveProperty("readings");
    expect(restored[0].groups[0]).toBe("G1");
    expect(restored[0].assignments[0]).toBe(0);
    expect(readSavedLayouts("invalid")).toEqual([]);
  });

  it("matches SciPy 1.15.3 f_oneway and NumPy ddof=1 for unbalanced data", () => {
    const { values, layout } = fixture([
      [4, 5, 7, 8, null],
      [6, 9, 10],
      [10, 12, 12, 15, 16],
    ]);
    values[95] = 900;
    layout.assignments[95] = "excluded";
    values[94] = 1000;
    const result = summarizeLayout(values, layout);
    const [between, within, total] = result.anova;
    expect(result.n).toBe(12);
    expect(result.groups.map(({ n }) => n)).toEqual([4, 3, 5]);
    expect(result.groups[0].mean).toBe(6);
    expect(result.groups[0].sd).toBeCloseTo(1.8257418583505538, 12);
    expect(result.groups[0].cv).toBeCloseTo(30.42903097250923, 12);
    expect(result.pooledSd).toBeCloseTo(2.1773242158072694, 12);
    expect(result.pooledCv).toBeCloseTo(22.919202271655468, 12);
    expect(result.meanRange).toBe(7);
    expect([between.df, within.df, total.df]).toEqual([2, 9, 11]);
    expect(between.ss).toBeCloseTo(114.33333333333333, 12);
    expect(within.ss).toBeCloseTo(42.66666666666667, 12);
    expect(total.ss).toBeCloseTo(157, 12);
    expect(between.ms).toBeCloseTo(57.16666666666666, 12);
    expect(within.ms).toBeCloseTo(4.740740740740741, 12);
    expect(between.f).toBeCloseTo(12.058593750000004, 12);
    expect(between.p).toBeCloseTo(0.002843483950710887, 11);
    expect(values[95]).toBe(900);
  });

  it("keeps small p-values and supports singleton groups when error DF remains", () => {
    const smallTail = fixture([
      [1, 2, 3],
      [100, 101, 102],
      [203, 204, 206],
    ]);
    const { p } = summarizeLayout(smallTail.values, smallTail.layout).anova[0];
    expect(p / 2.808632131890963e-12).toBeCloseTo(1, 8);

    const mixed = fixture([[-1, 1, 1e-15], [2, 4, 6, 8], [12], []]);
    const result = summarizeLayout(mixed.values, mixed.layout);
    expect(result.hasSingletons).toBe(true);
    expect(result.groupCount).toBe(3);
    expect(result.groups[0].cv).toBeNull();
    expect(result.groups[2].sd).toBeNull();
    expect(result.groups[3].mean).toBeNull();
    expect(result.anova[0].f).toBeCloseTo(13.18181818181818, 12);
    expect(result.anova[0].p).toBeCloseTo(0.010147498272428857, 9);
  });

  it.each([
    [[], null, null],
    [[[1, 2]], null, null],
    [[[1], [2]], null, null],
    [
      [
        [0.1, 0.1, 0.1],
        [0.1, 0.1],
      ],
      null,
      null,
    ],
    [
      [
        [1, 1],
        [2, 2],
      ],
      Infinity,
      0,
    ],
  ])("handles degenerate ANOVA for %j", (samples, f, p) => {
    const { values, layout } = fixture(samples);
    expect(summarizeLayout(values, layout).anova[0]).toMatchObject({ f, p });
  });

  it("retains the test statistic when squared-unit reporting overflows", () => {
    const base = fixture([
      [1, 2, 3],
      [5, 6, 7],
    ]);
    const wide = base.values.map((value) => (value === null ? value : value * 1e200));
    const row = summarizeLayout(wide, base.layout).anova[0];
    expect(row.ss).toBe(Infinity);
    expect(row.f).toBeCloseTo(summarizeLayout(base.values, base.layout).anova[0].f, 12);
  });

  it("writes Excel-friendly CSV with escaped names and literal numeric values", () => {
    expect(toCsv([["孔位", 'A,"B"', " =1+1", -3, null], ["G1"]])).toBe(
      '\uFEFF"孔位","A,""B""","\' =1+1",-3,\r\n"G1"',
    );
  });
});
