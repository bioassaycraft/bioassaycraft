// Three.js r174 math only. See vendor/three-LICENSE.txt.
// Positions are light-years, clock is milliseconds. No camera roll.
import { Vector3 as V, Quaternion, CatmullRomCurve3 } from "./vendor/three-math.js";

const vec = (a) => new V(...a);
const point = (s) => new V(s[3], s[4], s[5]);
const clamp = (x) => Math.max(0, Math.min(1, x));
const ease = (t) => t * t * (3 - 2 * t);
const axis = (a) => new V(Math.sin(a), Math.cos(a), 0);
export function forward(yaw, pitch) {
  return axis(yaw).multiplyScalar(Math.cos(pitch)).setZ(Math.sin(pitch)).toArray();
}
function look(a, b, t) {
  const q = new Quaternion().setFromUnitVectors(a, b);
  return a
    .clone()
    .applyQuaternion(new Quaternion().slerp(q, clamp(t)))
    .normalize();
}
// Near a celestial pole, the shortest arc can spin the horizon through
// almost 180 degrees. Interpolate azimuth separately for these steep turns.
function sight(a, b, t) {
  const start = Math.atan2(a.x, a.y);
  const diff = Math.atan2(b.x, b.y) - start;
  const pan = Math.atan2(Math.sin(diff), Math.cos(diff));
  if (Math.abs(pan) < 1.55 && Math.max(Math.abs(a.z), Math.abs(b.z)) < 0.92) return look(a, b, t);
  const pitch = Math.asin(a.z) * (1 - t) + Math.asin(b.z) * t;
  return vec(forward(start + pan * t, pitch));
}
function pose(eye, dir, focus) {
  return {
    eye: eye.toArray(),
    yaw: Math.atan2(dir.x, dir.y),
    pitch: Math.asin(Math.max(-1, Math.min(1, dir.z))),
    focus,
  };
}

// Pick a local corridor through catalogued stars. Prefer stars ahead, avoiding
// repeated reversals, poles and huge jumps between adjacent legs.
function corridor(pool, visited, origin, facing, count, rng) {
  const stars = [],
    knots = [origin];
  let heading = facing;
  for (let i = 0; i < count; i++) {
    const last = knots.at(-1);
    let candidates = pool.filter((s) => !visited.has(s[2]));
    if (!candidates.length) {
      visited.clear();
      candidates = pool;
    }
    const ranked = candidates
      .map((s) => {
        const drift = point(s).sub(last),
          length = drift.length(),
          unit = drift.normalize();
        const alignment = heading.dot(unit);
        // J2000 north galactic pole in the same equatorial frame as HYG.
        // Alternate dense-band and open-sky legs without a hard camera lock.
        const latitude = Math.abs(-0.86766615 * unit.x - 0.19807637 * unit.y + 0.45598378 * unit.z);
        const scenery = i % 4 === 3 ? Math.abs(latitude - 0.55) : latitude;
        const brightness = Math.max(0, Math.min(1, (s[6] - 1) / 7));
        const score =
          0.64 * scenery +
          0.23 * brightness +
          2.8 * (1 - alignment) +
          Math.abs(Math.log(Math.max(0.0001, length) / 32)) +
          Math.max(0, Math.abs(unit.z) - 0.85) * 8 +
          (length < 2 ? 10 : 0);
        return { s, score, unit, length };
      })
      .sort((a, b) => a.score - b.score);
    const { s, unit, length } = ranked[Math.floor(rng() * Math.min(9, ranked.length))];
    visited.add(s[2]);
    stars.push(s);
    const right = new V(unit.y, -unit.x, 0).normalize();
    // Keep a little negative space on either side of the subject.
    const offset = Math.min(12, length * 0.27);
    const side = right.dot(heading) > 0 ? -1 : 1;
    const next = point(s)
      .addScaledVector(unit, -offset)
      .addScaledVector(right, side * offset * 0.39);
    knots.push(next);
    heading = next.clone().sub(last).normalize();
  }
  return { stars, knots };
}

// The clock stays continuous through every knot. A ten-second logarithmic
// pull-away resolves Earth before switching to the interstellar distance scale.
export function voyage({
  eye,
  yaw,
  pitch,
  focus,
  pool,
  visited,
  count,
  seconds,
  depart,
  rng = Math.random,
}) {
  const origin = vec(eye),
    facing = vec(forward(yaw, pitch));
  const { stars, knots } = corridor(pool, visited, origin, facing, count, rng);
  const path = new CatmullRomCurve3(knots, false, "catmullrom", 0.4);
  // Look toward a representative point on each pass rather than tracking a
  // close star through a whip pan. The eye and optical axis now have separate clocks.
  const headings = stars.map((s, i) =>
    point(s)
      .sub(path.getPoint((i + 0.38) / count))
      .normalize(),
  );
  // Star counts in the current route's viewing cones (HYG absolute magnitudes).
  const density = headings.map((dir, i) => {
    const eye = path.getPoint((i + 0.38) / count);
    let visible = 0;
    for (const s of pool) {
      const offset = point(s).sub(eye);
      if (
        offset.dot(dir) > 0.84 * offset.length() &&
        s[6] + 5 * Math.log10(offset.length() / 32.6156) < 8
      )
        visible++;
    }
    return visible;
  });
  const low = Math.min(...density),
    spanCount = Math.max(1, Math.max(...density) - low);
  function richness(t) {
    const f = clamp(t) * Math.max(0, count - 1),
      i = Math.floor(f);
    return (
      (density[i] + (density[Math.min(count - 1, i + 1)] - density[i]) * ease(f - i) - low) /
      spanCount
    );
  }
  const leg = (seconds - (depart ? 10 : 0)) / count;
  const span = 0.14;
  const sample = (u) => path.getPoint(clamp(u / count));
  const exit = sample(span);
  const log = Math.log(exit.length() / Math.max(1e-10, origin.length()));
  const slope = ((10 / leg) * Math.log(sample(span + 0.0001).length() / exit.length())) / 0.0001;
  function frame(ms) {
    const sec = Math.min(seconds, Math.max(0, ms / 1000));
    const t = Math.max(0, (sec - (depart ? 10 : 0)) / leg);
    const u = t + (depart ? span * (1 - ease(Math.min(1, t))) : 0);
    const i = Math.min(count - 1, Math.floor(u)),
      local = u - i;
    let camera = sample(u);
    if (depart && sec < 10) {
      const k = sec / 10;
      // Pull away in log radius, bend past the limb and join the spline
      // with its radial and angular velocity at the ten-second mark.
      const radius = origin.length() * Math.exp(log * ease(k ** 1.32) + slope * k ** 4 * (k - 1));
      const tangent = sample(span + ((sec - 10) / leg) * 0.01)
        .normalize()
        .sub(exit.clone().normalize())
        .multiplyScalar(100);
      const out = exit
        .clone()
        .normalize()
        .addScaledVector(tangent, k * k)
        .normalize();
      camera = look(origin.clone().normalize(), out, ease(k ** 4.1)).multiplyScalar(radius);
    }
    const index = Math.max(0, u - 0.38);
    const j = Math.floor(index);
    const lead = sight(headings[j], headings[Math.min(j + 1, count - 1)], ease(index - j));
    const dir = sight(facing, lead, ease(clamp(depart ? (sec / 10) ** 2.4 : sec / (leg * 0.5))));
    const range = camera.distanceTo(point(stars[i]));
    const distance = focus + (Math.min(12, range) - focus) * ease(clamp(sec / 10));
    return { ...pose(camera, dir, distance), i, local };
  }
  return { frame, stars, richness, duration: seconds * 1000 };
}

// Manual visits and return use one moving eye while the sightline slews.
// The lateral component vanishes at both ends, preserving exact alignment.
export function transfer({ eye, yaw, pitch, focus, to, end, duration }) {
  const start = vec(eye),
    target = vec(to),
    facing = vec(forward(yaw, pitch));
  const delta = target.clone().sub(start),
    range = delta.length();
  const bearing = range > 1e-10 ? delta.normalize() : facing;
  const side = new V(bearing.y, -bearing.x, 0).normalize();
  const angle = facing.angleTo(bearing);
  function frame(ms) {
    const t = clamp(ms / duration),
      progress = ease(t);
    const k = end < 0.001 && range > end ? 1 - (1 - progress) ** 1.65 : progress;
    const r = range > 0 ? range * (end / range) ** k : end * k;
    const camera = target
      .clone()
      .addScaledVector(bearing, -r)
      .addScaledVector(side, ((0.24 * r * angle) / Math.PI) * Math.sin(Math.PI * progress));
    const dir = sight(facing, bearing, ease(clamp(t / 0.65)));
    return pose(camera, dir, focus + (r - focus) * ease(clamp(t / 0.5)));
  }
  return { eye, duration, frame };
}
