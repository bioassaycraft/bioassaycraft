import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { forward, transfer, voyage } from "../public/chronos/flight.js";
import { skyLayer } from "../public/chronos/starlight.js";

const pool = Array.from({ length: 12 }, (_, i) =>
  JSON.parse(
    readFileSync(
      new URL("../public/chronos/data/" + String(i).padStart(2, "0") + ".json", import.meta.url),
      "utf8",
    ),
  ),
)
  .flat()
  .filter((s) => s[2] && /^[A-Z][a-z]/.test(s[0]) && Math.hypot(...s.slice(3, 6)) < 1800);
const start = {
  eye: forward(0, 0.37).map((v) => -v * 0.00036),
  yaw: 0,
  pitch: 0.37,
  focus: 0.00036,
};
const norm = (a) => Math.hypot(...a),
  diff = (a, b) => a.map((v, i) => v - b[i]);
function plan(options = {}) {
  let seed = 251;
  return voyage({
    ...start,
    depart: true,
    seconds: 98,
    count: 7,
    visited: new Set(),
    pool,
    rng: () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    ...options,
  });
}
describe("Chronos camera", () => {
  it("leaves Earth immediately without a stationary pan or inward pass", () => {
    const { frame } = plan();
    expect(norm(diff(frame(0).eye, start.eye))).toBeLessThan(1e-12);
    let r = norm(start.eye);
    for (let ms = 100; ms <= 10000; ms += 100) {
      const next = norm(frame(ms).eye);
      expect(next).toBeGreaterThan(r);
      r = next;
    }
    expect(r).toBeGreaterThan(1);
  });
  it("joins the ten-second departure and each flyby without braking or a velocity jump", () => {
    const { frame } = plan();
    for (const t of [
      10000,
      ...Array.from({ length: 6 }, (_, i) => 10000 + ((i + 1) * 88000) / 7),
    ]) {
      const p = frame(t),
        a = diff(p.eye, frame(t - 1).eye),
        b = diff(frame(t + 1).eye, p.eye);
      expect(norm(a)).toBeGreaterThan(0.00001);
      expect(norm(diff(a, b)) / norm(a)).toBeLessThan(0.01);
    }
  });
  it.each([
    [28, 2],
    [98, 7],
    [290, 21],
  ])("keeps the entire %i second route wide and tracks each star", (seconds, count) => {
    const { stars, frame } = plan({ seconds, count });
    expect(new Set(stars).size).toBe(count);
    const seen = new Set();
    for (let t = 0; t <= seconds * 1000; t += 100) {
      const s = frame(t);
      seen.add(s.i);
      expect(norm(diff(s.eye, stars[s.i].slice(3, 6)))).toBeGreaterThan(0.011);
      expect(Number.isFinite(s.yaw + s.pitch + s.focus)).toBe(true);
    }
    expect(seen.size).toBe(count);
  });
  it("keeps pose when redirected and ends on the home axis", () => {
    const start = plan().frame(34567);
    const { frame } = transfer({ ...start, to: [0, 0, 0], end: 0.00036, duration: 10000 });
    expect(norm(diff(frame(0).eye, start.eye))).toBeLessThan(1e-10);
    const end = frame(10000);
    expect(
      norm(
        diff(
          end.eye,
          forward(end.yaw, end.pitch).map((n) => -n * 0.00036),
        ),
      ),
    ).toBeLessThan(1e-10);
  });
  it("retains Canvas rendering without WebGL2", () => {
    vi.stubGlobal("document", {
      createElement: () => ({ style: {}, setAttribute() {}, getContext: () => null }),
    });
    try {
      expect(skyLayer({})).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
