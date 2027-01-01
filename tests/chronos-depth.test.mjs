import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { sectors } from "../public/chronos/depth.js";

it("loads a complete bright overview and 32 disjoint sky regions", () => {
  let count = 0,
    bad = 0;
  for (let i = 0; i <= 32; i++) {
    const file = new URL(
      "../public/chronos/data/halo/" + String(i).padStart(2, "0") + ".bin",
      import.meta.url,
    );
    const data = readFileSync(file);
    expect(data.length % 8).toBe(0);
    if (i === 32) expect(data.length / 8).toBe(32768);
    count += data.length / 8;
    for (let k = 0; k < data.length; k += 8) {
      const ra = (data.readUInt16LE(k) * 8) / 65535;
      const dec = (data.readUInt16LE(k + 2) * 4) / 65535;
      if (!data.readUInt16LE(k + 4)) bad++;
      if (
        i < 32 &&
        (Math.abs(ra - (i % 8) - 0.5) > 0.5001 || Math.abs(dec - Math.floor(i / 8) - 0.5) > 0.5001)
      )
        bad++;
    }
  }
  expect(bad).toBe(0);
  expect(count).toBe(1048576);
});
it("covers the RA wrap and expands the cone away from Earth", () => {
  const local = sectors([1, 0, 0], 0.42, 0);
  expect(local).toEqual(expect.arrayContaining([8, 15, 16, 23]));
  expect(local.length).toBeLessThan(32);
  expect(sectors([1, 0, 0], 0.42, 350).length).toBeGreaterThan(local.length);
});
