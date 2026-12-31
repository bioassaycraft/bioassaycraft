// Equirectangular Earth maps projected onto an orthographic sphere.
// Solar declination and equation of time use a low-order approximation.
const tau = Math.PI * 2;
let maps,
  globe = document.createElement("canvas"),
  pen = globe.getContext("2d"),
  pixels,
  vals,
  last = -1,
  dirty = true;
let lon = (112 / 360) * tau,
  lat = 0.36,
  mag = 1,
  locked = 0;
export function turn(x, y) {
  lon -= x * 0.005;
  lat = Math.max(-1.45, Math.min(1.45, lat + y * 0.005));
  dirty = true;
  locked = performance.now() + 4500;
}
export function magnify(k) {
  mag = Math.max(0.4, Math.min(4, mag / k));
  dirty = true;
}
export function resetEarth() {
  lon = (112 / 360) * tau;
  lat = 0.36;
  mag = 1;
  dirty = true;
}
export async function initEarth() {
  maps = await Promise.all(
    ["day", "night", "cloud"].map(async (name) => {
      let im = new Image();
      im.src = "./earth/" + name + ".webp";
      await im.decode();
      let c = document.createElement("canvas");
      c.width = 2560;
      c.height = 1280;
      let p = c.getContext("2d");
      p.drawImage(im, 0, 0, 2560, 1280);
      return p.getImageData(0, 0, 2560, 1280).data;
    }),
  );
}
function geometry(n) {
  if (globe.width !== n || !pixels) {
    globe.width = globe.height = n;
    pixels = pen.createImageData(n, n);
    vals = new Float32Array(n * n * 5);
  }
  let sl = Math.sin(lat),
    cl = Math.cos(lat);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      let x = ((i + 0.5) * 2) / n - 1,
        y = 1 - ((j + 0.5) * 2) / n,
        z = 1 - x * x - y * y,
        k = (j * n + i) * 5;
      if (z <= 0) {
        vals[k] = -1;
        continue;
      }
      z = Math.sqrt(z);
      let a = y * cl + z * sl,
        b = z * cl - y * sl;
      vals[k] = z;
      vals[k + 1] = 1280 + (Math.atan2(x, b) * 2560) / tau;
      vals[k + 2] = Math.min(1279, Math.floor(640 - (Math.asin(a) * 2560) / tau)) * 2560;
      vals[k + 3] = a;
      vals[k + 4] = b;
    }
  dirty = false;
}
function shade(ms, n) {
  let now = Date.now(),
    day = (now - Date.UTC(new Date(now).getUTCFullYear(), 0, 1)) / 86400000,
    year = (tau * day) / 365.2422;
  let dec = 0.409 * Math.sin(year - 1.38),
    B = year - 1.39,
    eq = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  let sun = Math.PI - (((now / 86400000) % 1) + eq / 1440) * tau - lon;
  let sx = Math.sin(sun) * Math.cos(dec),
    sy = Math.sin(dec),
    sz = Math.cos(sun) * Math.cos(dec);
  let [D, N, C] = maps,
    o = pixels.data,
    shift = (lon / tau) * 2560,
    wind = ms * 0.00075;
  for (let k = 0, p = 0; k < vals.length; k += 5, p += 4) {
    let z = vals[k];
    if (z < 0) continue;
    let x = ((((p / 4) % n) + 0.5) * 2) / n - 1,
      light = x * sx + vals[k + 3] * sy + vals[k + 4] * sz;
    let u = vals[k + 1] + shift + 256000,
      v = vals[k + 2],
      idx = (((u | 0) % 2560) + v) * 4;
    let cloud = C[((((u - wind + 2560000) | 0) % 2560) + v) * 4] / 255;
    let dusk = Math.max(0, Math.min(1, (light + 0.14) * 4.5)),
      lit = 0.035 + 0.93 * Math.sqrt(Math.max(0, light)) + 0.19 * dusk;
    let rim = (1 - z) ** 3,
      haze = rim * (0.25 + 0.75 * dusk),
      city = (1 - dusk) * (1.32 - cloud * 0.7);
    let glow = Math.max(0, 1 - Math.abs(light - 0.02) * 9) * (0.23 + 0.77 * rim);
    let water = D[idx + 2] > D[idx] * 1.35 && D[idx + 1] < 120;
    let spec = water
      ? Math.max(
          0,
          1 -
            ((light + z) /
              Math.sqrt(Math.max(0.01, 2 + 2 * (sz * Math.cos(lat) + sy * Math.sin(lat)))) -
              1) **
              2 *
              1700,
        ) * dusk
      : 0;
    let fog = cloud * (lit * 215 + 7),
      surface = lit * (1 - cloud * 0.68);
    o[p] = D[idx] * surface + N[idx] * city + fog + 38 * haze + 98 * glow + 68 * spec;
    o[p + 1] =
      D[idx + 1] * surface + N[idx + 1] * city + fog + 100 * haze + 42 * glow + 72 * spec + 3;
    o[p + 2] =
      D[idx + 2] * surface + N[idx + 2] * city + fog + 182 * haze + 76 * spec + 12 + 15 * dusk;
    o[p + 3] = 255;
  }
  pen.putImageData(pixels, 0, 0);
}
export function earth(ctx, x, y, r, ms, dragging) {
  if (!maps) return;
  r *= mag;
  let n = Math.min(860, Math.max(320, Math.round(r * 2.3)));
  if (!pixels || dirty || last < 0 || ms - last > 85) {
    if (!dragging && ms > locked) lon += Math.min(130, ms - last) * 0.000064;
    if (dirty || !pixels || Math.abs(globe.width - n) > 70) geometry(n);
    shade(ms, globe.width);
    last = ms;
  }
  let l = ctx.createRadialGradient(x, y, 0.96 * r, x, y, 1.26 * r);
  l.addColorStop(0, "#a5deff");
  l.addColorStop(0.14, "#529fffaa");
  l.addColorStop(0.27, "#307cd744");
  l.addColorStop(1, "#126ac000");
  ctx.fillStyle = l;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.26, 0, tau);
  ctx.fill();
  ctx.drawImage(globe, x - r, y - r, r * 2, r * 2);
}
export function earthCenter() {
  return [(lat * 360) / tau, (((((lon * 360) / tau + 180) % 360) + 360) % 360) - 180];
}
export function facePlace(y, x) {
  lat = (y * tau) / 360;
  lon = (x * tau) / 360;
  mag = 1;
  dirty = true;
  locked = performance.now() + 30000;
}
export function factor() {
  return mag;
}
