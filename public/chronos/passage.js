// A Julian light-year corresponds to 365.25 days. Use a half-open civil year
// in UTC, not rounded age. Coordinates are catalogue estimates, not light cones.
const yearMS = 365.25 * 86400000;
export function birthMatches(stars, year, now = Date.now()) {
  const lower = (now - Date.UTC(year + 1, 0, 1)) / yearMS;
  const upper = (now - Date.UTC(year, 0, 1)) / yearMS;
  return stars
    .filter((s) => s[2] !== 0)
    .map((s) => {
      const ly = Math.hypot(...(s.origin || s.slice(3, 6)));
      return { s, ly, epoch: now - ly * yearMS };
    })
    .filter((x) => x.ly > lower && x.ly <= upper)
    .sort((a, b) => a.ly - b.ly);
}
export function nearby(data) {
  if (data.byteLength !== 6671 * 24) throw Error("Incomplete nearby catalogue");
  const view = new DataView(data);
  return Array.from({ length: data.byteLength / 24 }, (_, i) => {
    const k = 24 * i,
      gaia = view.getBigInt64(k, true).toString();
    const s = [
      "",
      0,
      -1 - i,
      ...[8, 12, 16, 20].map((j) => view.getFloat32(k + j, true)),
      "",
      0.65,
    ];
    s.gaia = gaia;
    return s;
  });
}
export const rates = [0, 1, 5, 20, 50, 100, 250, 500, 1000];
export const rateAt = (x) => Math.sign(x) * rates[Math.abs(x)];
export function tickEpoch(offset, rate, seconds) {
  return Math.min(10000, Math.max(-10000, offset + rate * seconds));
}
const clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
// Derive a low frequency envelope only. Rest intervals approximate phrase breaks;
// no pitch data is needed. Build once per playback, never in the render loop.
export function dynamics(events, seconds) {
  const n = Math.ceil(seconds * 2) + 1;
  const energy = new Float64Array(n),
    breaks = new Float64Array(n);
  let end = 0;
  for (const [at, , length, velocity] of events) {
    const i = Math.floor(at / 500);
    if (i >= n) continue;
    const amp = (velocity / 100) ** 1.6;
    energy[i] += amp;
    const steps = Math.min(8, Math.floor(length / 500));
    for (let j = 1; j <= steps && i + j < n; j++) energy[i + j] += (amp * 0.38) / (1 + j);
    if (at - end > 280) breaks[Math.max(0, i - 1)] = clamp((at - end) / 900);
    end = Math.max(end, at + length);
  }
  const envelope = energy.map((_, i) => {
    let value = 0,
      weight = 0;
    for (let j = Math.max(0, i - 5); j <= Math.min(n - 1, i + 5); j++) {
      const w = 6 - Math.abs(j - i);
      value += w * Math.sqrt(energy[j]);
      weight += w;
    }
    return value / weight;
  });
  const peak = Math.max(0.001, ...envelope);
  return (t) => {
    const i = Math.min(n - 1, Math.max(0, Math.round(t * 2)));
    const a = envelope[i] / peak;
    const rest = Math.max(breaks[i], 0.6 * (breaks[i - 1] || 0), 0.6 * (breaks[i + 1] || 0));
    return (
      0.82 +
      0.35 * a +
      0.14 * smooth((a - 0.76) / 0.24) -
      0.15 * rest -
      0.19 * smooth((t - seconds + 20) / 14)
    );
  };
}

// Integrate speed and normalize the travel clock. Keep departure and return
// fixed. Retiming on track change starts at the current path position.
export function pace(start, end, from, energy, richness) {
  if (start >= end) return () => end;
  const steps = Math.ceil((end - start) / 250);
  const map = new Float64Array(steps + 1);
  const span = end - start;
  for (let i = 0; i < steps; i++) {
    const u = (i + 0.5) / steps;
    const speed = (energy?.((span * u) / 1000) ?? 1) * (1.09 - 0.19 * richness(u));
    map[i + 1] = map[i] + 1 + (speed - 1) * smooth(Math.min(u, 1 - u) * 10);
  }
  return (ms) => {
    if (ms <= start) return from;
    if (ms >= end) return end;
    const x = ((ms - start) / span) * steps,
      j = Math.floor(x);
    return from + ((end - from) * (map[j] + (x - j) * (map[j + 1] - map[j]))) / map[steps];
  };
}

// A sparse cohort must never spill into the general catalogue or repeat a leg.
export function cohortRoute(rows, current, count, seconds, depart) {
  const pool = rows.map(({ s }) => s).filter((s) => s !== current);
  const size = Math.min(count, pool.length);
  return { pool, count: size, seconds: size < count ? size * 14 + (depart ? 10 : 0) : seconds };
}
