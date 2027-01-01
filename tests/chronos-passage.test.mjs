import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import {
  birthMatches,
  nearby,
  rateAt,
  tickEpoch,
  dynamics,
  pace,
} from "../public/chronos/passage.js";
it("matches emission years by catalogue origin excluding Sol", () => {
  const a = Object.assign(["", 0, 1, 5, 0, 0], { origin: [36.5, 0, 0] });
  expect(
    birthMatches(
      [a, ["", 0, 0, 36.5, 0, 0], ["", 0, 2, 35.5, 0, 0]],
      1990,
      Date.UTC(2027, 0, 1),
    ).map((x) => x.s),
  ).toEqual([a]);
});
it("retains unique Gaia source IDs", () => {
  const rows = nearby(Uint8Array.from(readFileSync("public/chronos/data/near.bin")).buffer);
  expect(new Set(rows.map((s) => s.gaia)).size).toBe(6671);
  expect(rows.every((s) => /^\d+$/.test(s.gaia) && Math.hypot(...s.slice(3, 6)) <= 160.001)).toBe(
    true,
  );
});
it("reverses, pauses and caps the epoch", () => {
  expect(tickEpoch(100, rateAt(-5), 1)).toBe(0);
  expect(rateAt(0)).toBe(0);
  expect(tickEpoch(9999, rateAt(8), 1)).toBe(10000);
});
it("slows in rests and at the end", () => {
  const e = dynamics([[10000, 0, 500, 100]], 60);
  expect(e(10)).toBeGreaterThan(e(20));
  expect(e(59)).toBeLessThan(e(20));
});
it("retimes monotonically while preserving endpoints", () => {
  const f = pace(
    10000,
    50000,
    13000,
    (t) => (t < 20 ? 1.2 : 0.8),
    (u) => u,
  );
  expect(f(10000)).toBe(13000);
  expect(f(50000)).toBe(50000);
  expect(f(30000)).toBeGreaterThan(31500);
  for (let i = 10001; i <= 50000; i += 150) expect(f(i)).toBeGreaterThan(f(i - 1));
});
import { cohortRoute } from "../public/chronos/passage.js";
import { voyage } from "../public/chronos/flight.js";
it("uses only matching stars including unnamed Gaia stars, with no repeats on sparse routes", () => {
  const a = ["", 0, 8, 1, 2, 3, 4],
    b = ["", 0, -2, 15, 14, 16, 7],
    c = ["", 0, 10, 6, 27, 8, 3];
  const rows = [a, b, c].map((s) => ({ s }));
  const route = cohortRoute(rows, a, 7, 98, false);
  expect(route.pool).toEqual([b, c]);
  expect(route.seconds).toBe(28);
  const trip = voyage({
    ...route,
    eye: [1, 0, 0],
    yaw: 0,
    pitch: 0,
    focus: 3,
    depart: false,
    visited: new Set(),
  });
  expect(new Set(trip.stars)).toEqual(new Set([b, c]));
  expect(cohortRoute([{ s: a }], a, 7, 98, false).count).toBe(0);
  expect(cohortRoute([{ s: a }], null, 7, 98, true).seconds).toBe(24);
});
