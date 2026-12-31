// node verify.mjs · NASA/JPL Horizons, 2026-01-01 00:00 TDB, ecliptic J2000
// VECTORS, TLIST=2461041.5, OUT_UNITS=AU-D, targets 199..899 @10, 301 @399.
import { readFileSync as read } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const env = { Date };
vm.runInNewContext(read(new URL("./orrery/sky.js", import.meta.url), "utf8"), env);
globalThis.Astronomy = env.Astronomy;
const { vector, names } = await import("./solar.js");
const refs = [
  [-0.2152013043776677, -0.4092076157002721, -0.01370326959192366],
  [0.08887724961635655, -0.7217623823170807, -0.01504405657506193],
  [-0.1742814809205833, 0.9677589202546031, -5.944511017526243e-5],
  [0.3405796768622151, -1.387002015945254, -0.03741722678770108],
  [-1.694003692586729, 4.928882358715955, 0.01742622062607817],
  [9.507341652288904, 0.2577390400089007, -0.3829356818352184],
  [9.88031093044225, 16.80001212363503, -0.06571963979184414],
  [29.87212235896263, 0.5189383438441971, -0.6990674873090486],
  [0.0009647578994045626, 0.002201875129333777, 0.0002122555367574619],
];
for (const [i, p] of refs.entries()) {
  const a = vector(i, Astronomy.AstroTime.FromTerrestrialTime(2461041.5 - 2451545).date);
  const angle =
    Math.acos(
      Math.min(1, a.reduce((v, n, j) => v + n * p[j], 0) / Math.hypot(...a) / Math.hypot(...p)),
    ) * 206264.806;
  console.log(names[i], angle.toFixed(2), "arcsec");
  assert(angle < 60);
}
const json = (name) => JSON.parse(read(new URL("./data/" + name + ".json", import.meta.url)));
let stars = [];
for (let i = 0; i < 12; i++) {
  const id = String(i).padStart(2, "0"),
    s = json(id),
    v = json("v" + id);
  assert.equal(s.length, v.length);
  assert(v.every((row) => row.length === 3 && row.every(Number.isFinite)));
  stars.push(...s);
}
const hips = new Set(stars.map((s) => s[1])),
  ex = json("systems");
assert(Object.keys(ex).every((k) => hips.has(+k)));
assert.equal(ex[70890].length, 2);
console.log(stars.length, Object.keys(ex).length, Object.values(ex).flat().length);
