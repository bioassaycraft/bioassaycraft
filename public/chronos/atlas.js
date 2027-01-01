import { cohortRoute } from "./passage.js";
import { forward, transfer, voyage } from "./flight.js";
import { skyLayer } from "./starlight.js";
import { place } from "./ground.js";
import { facePlace } from "./earth.js";
import { earth, initEarth, turn, magnify, resetEarth } from "./earth.js";
import { birthMatches, nearby, pace, rateAt, tickEpoch } from "./passage.js";
import { initMusic, scene, remaining, soundtrack } from "./music.js";
let homeMode = true,
  earthInView = true,
  trip = null,
  visited = new Set(),
  planetReady = false;
initEarth()
  .then(() => {
    planetReady = true;
    moving = 1;
  })
  .catch(() => {
    $("facts").textContent = "地球影像加载失败，请刷新";
  });
const $ = (s) => document.getElementById(s),
  canvas = $("sky"),
  ctx = canvas.getContext("2d"),
  tau = Math.PI * 2;
const cn = {
  Sol: "太阳",
  "Proxima Centauri": "比邻星",
  Sirius: "天狼星",
  Vega: "织女星",
  Betelgeuse: "参宿四",
  Rigel: "参宿七",
  Polaris: "北极星",
  Deneb: "天津四",
  Arcturus: "大角星",
  Altair: "牛郎星",
  Capella: "五车二",
  Aldebaran: "毕宿五",
  Antares: "心宿二",
  Fomalhaut: "北落师门",
  Pollux: "北河三",
  Castor: "北河二",
  "Rigil Kentaurus": "南门二",
  Canopus: "老人星",
};
const stars = [],
  palette = ["#97b8ff", "#b7d4ff", "#e0eeff", "#fff5dc", "#ffd6a4", "#ffad72", "#ff874c"];
const sprite = palette.map((color) => {
  let b = document.createElement("canvas");
  b.width = b.height = 96;
  let c = b.getContext("2d"),
    l = c.createRadialGradient(48, 48, 0, 48, 48, 48);
  for (let [u, x] of [
    [0, "#fff"],
    [0.085, "#fff"],
    [0.13, color],
    [0.165, color + "89"],
    [0.32, color + "39"],
    [0.65, color + "0d"],
    [1, color + "00"],
  ])
    l.addColorStop(u, x);
  c.fillStyle = l;
  c.fillRect(0, 0, 96, 96);
  return b;
});
let w,
  h,
  cx,
  cy,
  dpr,
  selected,
  yaw = 0,
  pitch = 0.37,
  scale = 45,
  goal = 45,
  center = [0, 0, 0],
  flight,
  points = [],
  moving = 1,
  last = 0,
  travel = false,
  clicked = 0,
  quiet = false;
const pos = (s) => s.slice(3, 6),
  dist = (s) => Math.hypot(...pos(s)),
  label = (s) => cn[s[0]] || s[0] || id(s),
  id = (s) => (s.gaia ? "Gaia DR3 · …" + s.gaia.slice(-6) : s[1] ? "HIP " + s[1] : "HYG " + s[2]),
  color = (s) => Math.max(0, Math.min(6, Math.floor((s[8] + 0.35) * 3.2)));
const fmt = (v) => v.toLocaleString("zh-CN", { maximumFractionDigits: v < 0.1 ? 5 : 2 });
function button(p, text, cb) {
  let b = document.createElement("button");
  b.textContent = text;
  b.onclick = cb;
  $(p).append(b);
  return b;
}
function resize() {
  w = innerWidth;
  h = innerHeight;
  cx = w * (w < 760 ? 0.5 : 0.56);
  cy = h * (w < 760 ? 0.41 : 0.46);
  dpr = Math.min(devicePixelRatio, 2);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  moving = 1;
}
const gpu = skyLayer(canvas, () => {
  moving = 1;
});
onresize = resize;
resize();
let looking = false,
  drifting = false,
  delta = 0,
  systems = {},
  velReady = true;
let speed = 0,
  epochElapsed = 0;
function speedTo(step) {
  speed = rateAt(step);
  $("shift").value = step;
  const value = speed ? (speed > 0 ? "+" : "−") + Math.abs(speed) + " 年/秒" : "暂停";
  $("rateLabel").textContent = value;
  $("shift").setAttribute("aria-valuetext", value);
}
function setClock(open) {
  const wasOpen = $("years").classList.contains("open");
  $("clock").setAttribute("aria-expanded", String(open));
  $("years").classList.toggle("open", open);
  if (!open) {
    if (wasOpen && velReady)
      $("facts").textContent = "恒星自行推演 · " + $("period").textContent + " · 已暂停";
    speedTo(0);
    return;
  }
  // Freeze the observer at its last rendered pose, including mid-flight.
  cancelTrip();
  flight = null;
  drifting = false;
  $("drift").textContent = "星海漂浮";
  $("siblings").hidden = true;
  if (velReady) {
    speedTo(delta >= 10000 ? -5 : 5);
    $("facts").textContent = "恒星自行推演 · 相对 J2000 · 滑杆居中暂停";
  }
  moving = 1;
}
$("clock").onclick = (e) => {
  const open = !$("years").classList.contains("open");
  setClock(open);
  if (open && !e.detail) $("shift").focus({ preventScroll: true });
};
for (const type of ["pointerdown", "focusin"]) {
  document.addEventListener(type, (e) => {
    if ($("years").classList.contains("open") && !e.target.closest("#clock,#years"))
      setClock(false);
  });
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("years").classList.contains("open")) {
    setClock(false);
    $("clock").focus({ preventScroll: true });
  }
});
function mode(next) {
  if (next !== "space") setClock(false);
  looking = false;
  drifting = false;
  $("drift").textContent = "星海漂浮";
  document.body.classList.toggle("space", next === "space");
}
$("drift").onclick = () => {
  if (!stars.length) return;
  if (drifting) {
    flight = null;
    drifting = false;
    $("drift").textContent = "星海漂浮";
    $("facts").textContent = "点选星光，或继续向前漂浮。";
    return;
  }
  cancelTrip();
  $("siblings").hidden = true;
  if (homeMode) {
    select(stars[0]);
    earthInView = true;
    // Depart tangentially so forward drift never doubles back through Earth.
    const direction = forward(yaw + Math.PI / 2, 0);
    aim(
      flight.eye.map((v, i) => v + 10 * direction[i]),
      5,
      5200,
    );
    $("name").textContent = "星海";
    $("code").textContent = "HYG / 自由航行";
    $("sub").textContent = "";
    $("fly").style.display = "none";
    $("details").style.display = "none";
  } else flight = null;
  looking = false;
  drifting = true;
  $("drift").textContent = "停下";
  $("facts").textContent = "向前漂浮 · 拖动转向，缩放调速";
};
function shiftYears(offset) {
  delta = offset;
  for (const s of stars)
    if (s.vel) for (let j = 0; j < 3; j++) s[3 + j] = s.origin[j] + (delta * s.vel[j]) / 1e8;
  gpu?.positions(stars);
  const year = Math.round(delta);
  const text = year ? (year > 0 ? "+" : "") + year + " 年" : "J2000";
  $("clock").classList.toggle("active", !!delta);
  $("clock").title = "恒星时间 · " + text;
  $("period").textContent = text;
  moving = 1;
}
$("shift").oninput = () => speedTo(+$("shift").value);
$("zero").onclick = () => {
  speedTo(0);
  shiftYears(0);
};
function present() {
  setClock(false);
  if (delta) shiftYears(0);
}
function select(s, near = false, duration = 0) {
  setClock(false);
  $("siblings").hidden = true;
  mode("space");

  if (!duration) cancelTrip();
  if (s === stars[0]) earthInView = false;
  $("details").style.display = "";
  homeMode = false;
  document.body.classList.remove("earth");
  scene(near ? "星夜" : "远行");
  $("details").textContent = "观测资料";
  $("sub").style.display = "";
  $("fly").style.display = "";

  selected = s;
  if (!duration) aim(pos(s), near ? 0.0005 : Math.max(4, Math.min(55, dist(s) * 0.18 + 6)), 4400);
  travel = near;
  $("code").textContent = id(s) + "　/　" + (s[7] || "光谱未知");
  $("name").textContent = label(s);
  $("sub").textContent = cn[s[0]] ? s[0] : s[0] ? id(s) : "";
  $("facts").textContent =
    (s[2] === 0 ? "太阳系原点" : "距太阳 " + fmt(dist(s)) + " 光年") + "　·　绝对星等 " + s[6];
  if (systems[s[1]]) $("details").textContent = "行星 · " + systems[s[1]].length;
  $("fly").textContent = near ? "拉远　↙" : "飞近　↗";
  moving = 1;
}
function cancelTrip() {
  trip = null;

  $("wander").textContent = "随光漫游";
}
function home(initial = false) {
  if (!stars.length) return;
  cancelTrip();
  if (homeMode && !initial) {
    if (!flight) resetEarth();
    moving = 1;
    return;
  }
  present();
  $("siblings").hidden = true;
  if (initial || !earthInView) resetEarth();
  selected = stars[0];
  earthInView = homeMode = true;
  mode("earth");
  const saved = place();
  if (saved && initial) facePlace(saved.lat, saved.lng);
  $("details").style.display = "";
  scene("归途");
  document.body.classList.add("earth");
  $("code").textContent = "EARTH　/　太阳系 · 第三颗行星";
  $("name").textContent = "地球";
  $("sub").textContent = saved?.name || "Home";
  $("facts").textContent = "从这里出发，也可以随时回来。";
  $("fly").style.display = "none";
  $("details").textContent = "此刻的地球";
  if (initial) {
    flight = null;
    scale = goal = 0.00036;
    center = [0, 0, 0];
  } else {
    aim([0, 0, 0], 0.00036, 10000);
  }
  moving = 1;
}
function wander() {
  if (!stars.length) return;
  if (trip) {
    flight = null;
    moving = 1;
    cancelTrip();
    return;
  }
  present();
  const seconds = remaining();
  const length = seconds >= 38 ? seconds - 10 : 98;
  const total = Math.max(1, Math.round(length / 14));
  const cohort = birthRows.length > 0;
  const depart = homeMode && !flight;
  const route = cohort
    ? cohortRoute(birthRows, selected, total, length, depart)
    : {
        count: total,
        seconds: length,
        pool: stars.filter(
          (s) => s[0] && s[2] && s !== selected && s[0].match(/^[A-Z][a-z]/) && dist(s) < 1800,
        ),
      };
  if (!route.pool.length) {
    $("facts").textContent = birthYear + " 年仅匹配当前这一颗星。再点蛋糕退出筛选。";
    return;
  }
  const view = camera();
  const used = new Set(cohort ? birthVisited : visited);
  if (cohort && route.pool.filter((s) => !used.has(s[2])).length < route.count) used.clear();
  trip = voyage({ ...view, ...route, visited: used, depart });
  flight = { ...trip, cohort, start: performance.now(), index: -1, lead: depart ? 10000 : 0 };
  advance(flight.start);
}
function announce(f, i) {
  const s = f.stars[i];
  f.index = i;
  (f.cohort ? birthVisited : visited).add(s[2]);
  select(s, false, f.duration);
  scene(i === 0 ? "启程" : "远行");
  $("wander").textContent = "停留 · " + (i + 1) + "/" + f.stars.length;
  if (f.cohort) {
    birthIndex = birthRows.findIndex((row) => row.s === s);
    displayBirth();
    return;
  }
  $("facts").textContent = "距家 " + fmt(dist(s)) + " 光年　·　" + s[7];
  const year = new Date().getFullYear() - Math.round(dist(s));
  f.caption = "今天抵达地球的星光，约在 " + year + " 年出发。";
}
$("wander").onclick = wander;
initMusic(show);
function closeLookup(restore = false) {
  $("searchBox").hidden = true;
  $("lookup").setAttribute("aria-expanded", "false");
  $("query").value = "";
  $("results").hidden = true;
  if (restore) $("lookup").focus({ preventScroll: true });
}
$("lookup").onclick = () => {
  if (!$("searchBox").hidden) return closeLookup(true);
  $("searchBox").hidden = false;
  $("lookup").setAttribute("aria-expanded", "true");
  $("query").focus({ preventScroll: true });
};
for (const type of ["pointerdown", "focusin"])
  document.addEventListener(type, (e) => {
    if (!$("searchBox").hidden && !e.target.closest("#lookup,#searchBox")) closeLookup();
  });
$("searchBox").onkeydown = (e) => {
  if (e.key === "Escape" && !e.isComposing) closeLookup(true);
};
function find() {
  let q = $("query").value.toLowerCase().replace(/\s/g, "");
  $("results").replaceChildren();
  $("results").hidden = !q;
  if (!q) return;
  if (!stars.length) {
    $("results").textContent = "正在加载星表…";
    return;
  }
  if (["地球", "earth", "家", "home"].includes(q)) {
    button("results", "地球 · Home", () => {
      home();
      closeLookup(true);
    });
    return;
  }
  let matches = stars
    .filter((s) => s.key.includes(q))
    .sort((a, b) => a.key.indexOf(q) - b.key.indexOf(q))
    .slice(0, 8);
  matches.forEach((s) =>
    button("results", label(s) + (label(s) === id(s) ? "" : " · " + id(s)), () => {
      select(s);
      closeLookup(true);
    }),
  );
  if (!matches.length) $("results").textContent = "没有匹配项，可试 51 Peg b 或天狼星";
}
$("query").oninput = find;
$("query").onfocus = find;
$("query").onkeydown = (e) => {
  if (!e.isComposing && e.key === "Enter" && !$("results").hidden) {
    e.preventDefault();
    $("results").querySelector("button")?.click();
  }
};
function show(html, wide = false) {
  $("body").innerHTML = html;
  $("panel").classList.toggle("wide", wide);
  $("panel").showModal();
}
$("close").onclick = () => $("panel").close();
$("panel").onclose = () => $("body").replaceChildren();
$("about").onclick = () =>
  show(
    `<small>CHRONOS　/　04</small><h2>穿行于邻近恒星之间</h2><p>右上角「星海漂浮」可自由航行。蛋糕点亮时，「随光漫游」只经过同龄星，结束时停在最后一颗。点年份可重选，再点蛋糕退出。普通漫游可从地球出发。若当前乐曲余时至少 38 秒，航程按出发时的余时安排，不随中途暂停或切歌重排。否则随机经过七颗恒星，约 108 秒后回家。漫游只看远景，点「飞近」可单独查看模拟表面。点「停留」结束自动航程。星标跟随正在接近的目标。镜头依乐谱力度、休止和星区疏密微调速度。点时钟可在原视野推演恒星位置，滑杆上推或右移前进，反向回溯，居中暂停。点 J2000 复位。音乐默认播放，点播放键可暂停，点曲名打开乐库。滑动改变视角，双指或滚轮缩放。点选星光，或输入星名和编号。飞近后看到的恒星表面是艺术模拟。静观时轻触空白处可恢复。</p><p>可点选恒星来自 David Nash / Astronomy Nexus 的 HYG v4.1。选取距离小于 50 秒差距、视星等不超过 6.5 或有专名的星，剔除距离占位值。以 J2000 为基准，按 HYG 速度分量做匀速直线推演，缺失径向速度及长期引力扰动会影响结果。颜色和大小为示意。越远的区域越不完整。</p><p>WebGL2 设备另按视野载入 Gaia Sky DR3 Weeny 星表的 1,048,576 条记录（2016 历元，近距记录另用于同龄星匹配，不参与年代推演）。银河远景来自 NASA SVS / Ernie Wright 的 Deep Star Maps 2020，按天球方向投影，经滤波和亮度处理，不表示三维尘埃。星色与光晕为视觉近似。</p><a href="https://svs.gsfc.nasa.gov/4851/" target="_blank" rel="noopener">NASA 全天图 ↗</a><a href="https://www.cosmos.esa.int/web/gaia/dr3" target="_blank" rel="noopener">ESA Gaia / DPAC ↗</a><a href="https://github.com/astronexus/HYG-Database" target="_blank" rel="noopener">HYG 原始数据 ↗</a><a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">星表 CC BY-SA 4.0 ↗</a>`,
  );
function coords(q) {
  const fixed = {
    M42: "83.8221 -5.3911",
    M31: "10.6847 +41.2688",
    M45: "56.75 +24.1167",
    M1: "83.6331 +22.0145",
  };
  if (fixed[q]) return fixed[q];
  const [x, y, z] = selected.origin || pos(selected),
    ra = ((Math.atan2(y, x) * 360) / tau + 360) % 360,
    dec = (Math.atan2(z, Math.hypot(x, y)) * 360) / tau;
  return ra.toFixed(7) + " " + dec.toFixed(7);
}
function atlas(target = "M42") {
  show(
    '<small>ALADIN LITE　/　CDS</small><h2>深空观测</h2><div id="targets"></div><iframe title="Aladin Lite 真实天空巡天影像"></iframe><div>从地球方向观测 · 影像由 CDS 在线加载　<a id="out" target="_blank" rel="noopener">单独打开 ↗</a></div>',
    true,
  );
  function view(q) {
    let u =
      "https://aladin.cds.unistra.fr/AladinLite/?target=" +
      encodeURIComponent(coords(q)) +
      "&fov=" +
      (q === target && q.startsWith("HIP") ? 0.18 : 2);
    $("out").href = u;
    $("body").querySelector("iframe").src = u;
  }
  for (let [n, k] of [
    ["猎户座大星云", "M42"],
    ["仙女座星系", "M31"],
    ["昴星团", "M45"],
    ["蟹状星云", "M1"],
  ])
    button("targets", n, () => view(k));
  view(target);
}
$("browse").onclick = () => atlas();
$("details").onclick = () => {
  if (!selected) return;

  if (homeMode) {
    show(
      '<small>BLUE MARBLE　/　HOME</small><h2>此刻的地球</h2><p>晨昏线按当前 UTC 时间近似计算。拖动旋转地球，双指或滚轮放大。初始视角朝向东亚。</p><p>地表采用 NASA Blue Marble，夜间灯光来自 2016 年 Black Marble。云层是历史云图的模拟漂移，地球大小与自转速度作了艺术处理，未接入实时气象。</p><a href="https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/" target="_blank" rel="noopener">NASA 夜间灯光 ↗</a>',
    );
    return;
  }
  let s = selected;
  show('<small>STELLAR RECORD</small><h2 id="title"></h2><p id="record"></p><div id="more"></div>');
  $("title").textContent = label(s);
  $("record").textContent =
    [s[0], id(s), "HYG " + s[2], s[7] || "未知光谱"].filter(Boolean).join("　") +
    "。日心坐标（光年） " +
    pos(s).map(fmt).join(" / ") +
    "。绝对星等 " +
    s[6] +
    "。" +
    (s[2] ? "按星表距离估算，现在到达太阳附近的星光已传播约 " + fmt(dist(s)) + " 年。" : "");
  if (s.gaia)
    $("record").textContent =
      "Gaia DR3 " +
      s.gaia +
      " · 2016 历元。距离约 " +
      fmt(dist(s)) +
      " 光年，绝对 G 星等 " +
      fmt(s[6]) +
      "。未提供自行推演。";
  const planets = systems[s[1]];
  if (planets) {
    let list = document.createElement("div");
    $("more").append(list);
    list.innerHTML = "<small>NASA · 系外行星档案</small>";
    for (let [name, days, au, r, method, year] of planets) {
      let row = document.createElement("p");
      row.textContent = [
        name,
        year,
        method,
        days ? fmt(days) + " 天" : "",
        au ? fmt(au) + " AU" : "",
        r ? fmt(r) + " 地球半径" : "",
      ]
        .filter(Boolean)
        .join(" · ");
      list.append(row);
    }
    let l = document.createElement("a");
    l.href = "https://exoplanetarchive.ipac.caltech.edu/";
    l.target = "_blank";
    l.rel = "noopener";
    l.textContent = "NASA 综合参数 · 部分为估算值 ↗";
    list.append(l);
  }
  if (delta) $("record").textContent += " 当前为相对 J2000 的线性推演，观测影像使用星表方向。";
  if (s[2] && s[1]) {
    button("more", "回望太阳", () => {
      $("panel").close();
      cancelTrip();
      flight = null;
      drifting = false;
      looking = true;
      $("drift").textContent = "星海漂浮";
      const [x, y, z] = pos(s),
        n = dist(s);
      yaw = Math.atan2(-x, -y);
      pitch = Math.asin(-z / n);
      center = [0, 0, 0];
      scale = goal = n;
      $("facts").textContent = "从这里望向太阳 · 光行时间约 " + fmt(n) + " 年";
      moving = 1;
    });
    button("more", "查看所在天区 ↗", () => atlas(id(s)));
    let l = document.createElement("a");
    l.href = "https://simbad.cds.unistra.fr/simbad/sim-id?Ident=" + encodeURIComponent(id(s));
    l.textContent = "SIMBAD ↗";
    l.target = "_blank";
    l.rel = "noopener";
    $("more").append(l);
  }
};
function zoom(k) {
  if (homeMode) {
    magnify(k);
    return;
  }
  cancelTrip();
  if (flight) {
    flight = null;
  }
  goal = Math.max(0.00035, Math.min(5500, goal * k));
  moving = 1;
}
$("plus").onclick = () => zoom(0.45);
$("minus").onclick = () => zoom(2.2);
$("home").onclick = () => home();
$("fly").onclick = () =>
  !$("siblings").hidden ? visitBirth(birthIndex, !travel) : selected && select(selected, !travel);
function toggle() {
  setClock(false);
  quiet = !quiet;
  document.body.classList.toggle("quiet", quiet);
  moving = 1;
}
$("mute").onclick = toggle;
onkeydown = (e) => {
  if (e.key === "Escape" && quiet) toggle();
};
let picking = false;
let touches = new Map(),
  drag = 0;
function gap() {
  let [p, q] = touches.values();
  return Math.hypot(p.x - q.x, p.y - q.y);
}
canvas.onpointerdown = (e) => {
  canvas.setPointerCapture(e.pointerId);
  touches.set(e.pointerId, e);
  drag = touches.size > 1 ? 100 : 0;
  $("results").hidden = true;
  $("query").blur();
};
canvas.onpointermove = (e) => {
  let p = touches.get(e.pointerId);
  if (!p) return;
  let prev = touches.size === 2 ? gap() : 0;
  touches.set(e.pointerId, e);
  if (prev) {
    zoom(prev / Math.max(1, gap()));
    return;
  }
  let dx = e.x - p.x,
    dy = e.y - p.y;
  drag += Math.abs(dx) + Math.abs(dy);
  if (homeMode) {
    turn(dx, dy);
    return;
  }
  if (flight && drag > 6) {
    cancelTrip();
    flight = null;
  }
  yaw -= dx * 0.005;
  pitch = Math.max(-1.55, Math.min(1.55, pitch + dy * 0.005));
  moving = 1;
};
canvas.onpointercancel = (e) => touches.delete(e.pointerId);
canvas.onpointerup = (e) => {
  touches.delete(e.pointerId);
  if (drag > 6) return;
  if (quiet) return toggle();

  if (homeMode) return;
  if (gpu && (flight || drifting)) {
    picking = true;
    paint(0, performance.now());
    picking = false;
  }
  let best = 22,
    s;
  for (let p of points) {
    let d = Math.hypot(p.x - e.x, p.y - e.y);
    if (d < best) {
      s = p;
      best = d;
    }
  }
  if (s) select(s, s === selected && !travel);
};
canvas.onwheel = (e) => {
  e.preventDefault();
  zoom(Math.exp(e.deltaY * 0.002));
};
// Fractal noise for an illustrative photosphere. Not a telescope image.
let seed = 21213,
  random = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  grid = Float32Array.from({ length: 65536 }, random);
function noise(x, y) {
  let i = Math.floor(x),
    j = Math.floor(y),
    u = x - i,
    v = y - j;
  i = (i + j * 256) & 65535;
  return (
    ((1 - u) * grid[i] + u * grid[(i + 1) & 65535]) * (1 - v) +
    v * ((1 - u) * grid[(i + 256) & 65535] + u * grid[(i + 257) & 65535])
  );
}
let texture, body;
function surface(s, x, y, r) {
  if (body !== s) {
    body = s;
    texture = document.createElement("canvas");
    texture.width = texture.height = 480;
    let c = texture.getContext("2d"),
      p = c.createImageData(480, 480),
      rgb = palette[color(s)]
        .slice(1)
        .match(/../g)
        .map((v) => parseInt(v, 16));
    for (let i = 0; i < 480; i++)
      for (let j = 0; j < 480; j++) {
        let a = (i - 240) / 240,
          b = (j - 240) / 240,
          z = 1 - a * a - b * b;
        if (z < 0) continue;
        let f = Math.sqrt(z),
          u = 120 + a * 13 + f * 1.5 + (s[2] % 50),
          v = 120 + b * 13 + noise(u, 70) * 1.3;
        let n = noise(u, v) * 0.41 + noise(u * 4, v * 4) * 0.26 + noise(u * 14, v * 14) * 0.33,
          k = 4 * (i + j * 480);
        for (let l = 0; l < 3; l++)
          p.data[k + l] =
            rgb[l] * (0.49 + f * 0.55) * (0.3 + n * 1.45) + Math.max(0, n - 0.53) * 260;
        p.data[k + 3] = 255;
      }
    c.putImageData(p, 0, 0);
  }
  ctx.drawImage(sprite[color(s)], x - r * 6, y - r * 6, 12 * r, 12 * r);
  ctx.drawImage(texture, x - r, y - r, r * 2, r * 2);
}
let lastEarth = 0,
  lastEpochFrame = 0;
function camera() {
  const axis = forward(yaw, pitch);
  return { eye: center.map((x, i) => x - scale * axis[i]), yaw, pitch, focus: scale };
}
function aim(to, end, duration) {
  flight = { ...transfer({ ...camera(), to, end, duration }), start: performance.now() };
  moving = 1;
}
function advance(ms) {
  const f = flight;
  const elapsed = Math.max(0, ms - f.start);
  let pathTime = elapsed;
  if (f.stars && elapsed < f.duration) {
    const audio = soundtrack();
    if (!f.map || f.energy !== audio?.energy) {
      const anchor = Math.max(f.lead, elapsed);
      const from = f.map ? f.map(anchor) : anchor;
      const energy = audio
        ? (t) => audio.energy(audio.offset + t + (anchor - elapsed) / 1000)
        : null;
      f.energy = audio?.energy;
      f.map = pace(anchor, f.duration, from, energy, (u) =>
        f.richness((from + (f.duration - from) * u) / f.duration),
      );
    }
    if (elapsed > f.lead) pathTime = f.map(elapsed);
  }
  const state = f.frame(pathTime);
  if (f.stars) f.progress = state.local;
  if (f.stars && state.i !== f.index) announce(f, state.i);
  yaw = state.yaw;
  pitch = state.pitch;
  scale = goal = state.focus;
  const axis = forward(yaw, pitch);
  center = state.eye.map((v, i) => v + axis[i] * scale);
  if (f.caption && state.local >= 0.55) {
    $("facts").textContent = f.caption;
    f.caption = null;
  }
  if (elapsed >= f.duration) {
    flight = null;
    if (f.cohort) {
      cancelTrip();
    } else if (f.stars) {
      home();
      $("facts").textContent = "欢迎回家。刚才经过了 " + f.stars.length + " 颗恒星。";
    }
  }
  moving = 1;
}
function draw(ms) {
  requestAnimationFrame(draw);
  if (!selected || ms - last < (gpu ? 14 : 23)) return;
  let dt = Math.min(65, ms - last);
  last = ms;
  if (speed && !$("panel").open && !document.hidden) {
    epochElapsed += Math.min(250, ms - lastEpochFrame);
    if (epochElapsed >= 45) {
      shiftYears(tickEpoch(delta, speed, epochElapsed / 1000));
      epochElapsed = 0;
      if (Math.abs(delta) >= 10000) speedTo(0);
    }
  }
  lastEpochFrame = ms;
  if (flight) advance(ms);
  if (Math.abs(goal - scale) > scale * 0.0001) {
    scale += (goal - scale) * 0.15;
    moving = 1;
  }
  if (homeMode && planetReady && ms - lastEarth > 65) {
    moving = 1;
    lastEarth = ms;
  }
  if (!delta && !speed && !flight && (quiet || trip) && !touches.size) {
    yaw += dt * 0.000042;
    moving = 1;
  }
  if (!flight && drifting && !$("panel").open) {
    let step = dt * 0.00017 * Math.max(2, scale);
    center[0] += Math.sin(yaw) * Math.cos(pitch) * step;
    center[1] += Math.cos(yaw) * Math.cos(pitch) * step;
    center[2] += Math.sin(pitch) * step;
    moving = 1;
  }

  if (!moving) return;
  moving = 0;
  paint(dt, ms);
}
function targetMark(x, y, t) {
  if (x < 12 || y < 20 || x > w - 12 || y > h - 48) return;
  const weight = Math.sin(Math.PI * Math.min(1, t)) ** 2;
  const radius = 18 - 6 * weight;
  ctx.save();
  ctx.strokeStyle = "#ffe0a7";
  ctx.fillStyle = "#fff0ce";
  ctx.lineWidth = 1.25;
  ctx.shadowColor = "#020818";
  ctx.shadowBlur = 4;
  ctx.globalAlpha = 0.62 + 0.38 * weight;
  for (let i = 0; i < 4; i++) {
    const a = (tau * (i + 0.5)) / 4;
    ctx.beginPath();
    ctx.arc(x, y, radius, a - 0.42, a + 0.42);
    ctx.stroke();
  }
  ctx.font = "12px system-ui";
  const text = label(selected);
  const left = x + radius + 12 + ctx.measureText(text).width > w - 56;
  ctx.textAlign = left ? "right" : "left";
  if (y > 100 && y < h - 125 && (!left || x - 26 > ctx.measureText(text).width)) {
    ctx.fillText(text, x + (left ? -1 : 1) * (radius + 9), y + 4);
  }
  ctx.restore();
}
function paint(dt, ms) {
  let sy = Math.sin(yaw),
    cyaw = Math.cos(yaw),
    sp = Math.sin(pitch),
    cp = Math.cos(pitch),
    focal = Math.min(w, h) * 1.03;
  const eye = camera().eye;
  const showEarth = earthInView && (homeMode || Math.hypot(...eye) < 0.2);
  const focusStar = looking ? stars[0] : selected;
  const accelerated = gpu?.draw({
    w,
    h,
    cx,
    cy,
    dpr,
    focal,
    sy,
    cyaw,
    sp,
    cp,
    eye,
    highlight: homeMode || drifting || focusStar.gaia ? -1 : focusStar.gpuIndex,
    earth: showEarth,
    inspect: !looking && !trip,
    epoch: delta,
  });
  if (accelerated) ctx.clearRect(0, 0, w, h);
  else {
    ctx.fillStyle = "#030711";
    ctx.fillRect(0, 0, w, h);
    let halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.7);
    halo.addColorStop(0, "#101e33");
    halo.addColorStop(1, "#01030a");
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);
  }
  points.length = 0;
  let labels = [],
    disc,
    globe;
  // During GPU flight, project only overlays. A tap requests a fresh pick pass.
  const fast = accelerated && (flight || drifting || homeMode || quiet || speed) && !picking;
  const visible = fast
    ? showEarth && selected !== stars[0]
      ? [stars[0], selected]
      : [selected]
    : stars;
  const targets = selected.gaia && !fast ? [...visible, selected] : visible;
  let marker;
  for (let s of targets) {
    let x = s[3] - center[0],
      y = s[4] - center[1],
      z = s[5] - center[2],
      v = x * sy + y * cyaw,
      d = scale + v * cp + z * sp;
    if (d < 0.00001) continue;
    let X = cx + (focal * (x * cyaw - y * sy)) / d,
      Y = cy - (focal * (z * cp - v * sp)) / d;
    const sep = Math.hypot(x * cyaw - y * sy, z * cp - v * sp, d);
    if (s === stars[0] && showEarth) {
      const radius =
        Math.min(w, h) * (w < 760 ? 0.35 : 0.296) * (0.00036 / Math.max(0.00036, sep)) ** 0.62;
      globe = [X, Y, Math.max(1.6, radius)];
      continue;
    }
    if (sep < 0.011 && !looking && !trip) {
      const r = Math.max(3, Math.min(w, h) * 0.16 * (0.0005 / Math.max(0.00035, sep)) ** 0.65);
      if (X > -6 * r && X < w + 6 * r && Y > -6 * r && Y < h + 6 * r) disc = [s, X, Y, r];
      continue;
    }
    if (X < 0 || X > w || Y < 0 || Y > h) continue;
    if (
      s === selected &&
      !homeMode &&
      !looking &&
      !drifting &&
      !quiet &&
      !speed &&
      (trip || !$("siblings").hidden || flight)
    ) {
      marker = { x: X, y: Y };
    }
    s.x = X;
    s.y = Y;
    points.push(s);
    const mag = s[6] + 5 * Math.log10(sep / 32.6156);
    let r = Math.min(36, Math.max(1.65, 14 * Math.pow(0.79, mag)));
    if (!homeMode && !drifting && s === (looking ? stars[0] : selected)) r = Math.max(24, r);
    if (!accelerated || s.gaia) {
      ctx.globalAlpha = Math.max(0.21, Math.min(1, 1.4 - mag * 0.092));
      ctx.drawImage(sprite[color(s)], X - r, Y - r, r * 2, r * 2);
    }
    if (s === (looking ? stars[0] : selected) || cn[s[0]] || (s[0] && r > 10)) labels.push(s);
  }
  ctx.globalAlpha = 1;
  if (disc) {
    surface(...disc);
    points = points.filter(
      (p) => p === selected || Math.hypot(p.x - disc[1], p.y - disc[2]) > disc[3],
    );
    labels = labels.filter((p) => Math.hypot(p.x - disc[1], p.y - disc[2]) > disc[3] + 35);
  }
  if (globe && planetReady) {
    const [x, y, r] = globe;
    if (x > -5 * r && x < w + 5 * r && y > -5 * r && y < h + 5 * r)
      if (r < 3) {
        ctx.fillStyle = "#b3dbff";
        ctx.beginPath();
        ctx.arc(x, y, r, 0, tau);
        ctx.fill();
      } else earth(ctx, x, y, r, ms, touches.size);
  }
  if (marker && !globe) targetMark(marker.x, marker.y, flight?.progress ?? 0.5);
  if (!quiet && !homeMode && !drifting && !flight && !speed) {
    labels.sort((a, b) => (a === selected ? -1 : b === selected ? 1 : !!cn[b[0]] - !!cn[a[0]]));
    let boxes = [];
    ctx.font = "12px system-ui";
    for (let s of labels) {
      let x = s.x,
        y = s.y;
      if (s === selected && (disc || marker)) continue;
      if (
        y < 100 ||
        y > h - 110 ||
        x > w - 80 ||
        x < 15 ||
        (x < w * 0.33 && y > h - 365) ||
        boxes.some((b) => Math.abs(b[0] - x) < 100 && Math.abs(b[1] - y) < 35)
      )
        continue;
      if (s === (looking ? stars[0] : selected)) {
        ctx.strokeStyle = "#efce91";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(x, y, 14, 0, tau);
        ctx.stroke();
      }
      ctx.fillStyle = s === selected ? "#ffdda9" : "#a5bed9";
      ctx.fillText(label(s), x + 19, y + 4);
      boxes.push([x, y]);
      if (boxes.length >= 14) break;
    }
  }
  $("dist").textContent =
    delta || speed
      ? "J2000 · " + (delta > 0 ? "+" : "") + Math.round(delta) + " 年"
      : drifting
        ? "距太阳约 " +
          fmt(
            Math.hypot(
              center[0] - scale * sy * cp,
              center[1] - scale * cyaw * cp,
              center[2] - scale * sp,
            ),
          ) +
          " 光年"
        : homeMode
          ? new Date().toLocaleTimeString("zh-CN") + " · 地球"
          : flight
            ? "航行中 …"
            : "视距 " + (scale < 0.011 ? fmt(scale * 63241) + " AU · 示意" : fmt(scale) + " 光年");
}
requestAnimationFrame(draw);
async function load() {
  const extra = fetch("./data/systems.json")
    .then((r) => r.json())
    .catch(() => ({}));
  let data = await Promise.allSettled(
    Array.from({ length: 12 }, async (_, i) => {
      let r = await fetch("./data/" + String(i).padStart(2, "0") + ".json");
      if (!r.ok) throw Error();
      let rows = await r.json();
      try {
        let velocity = await (
          await fetch("./data/v" + String(i).padStart(2, "0") + ".json")
        ).json();
        if (velocity.length !== rows.length) throw Error();
        rows.forEach((s, k) => {
          s.vel = velocity[k];
          s.origin = pos(s);
        });
      } catch {
        velReady = false;
      }
      return rows;
    }),
  );
  systems = await extra;
  if (!velReady) {
    $("shift").disabled = true;
    $("period").textContent = "速度资料未完整加载";
  }
  for (let d of data)
    if (d.status === "fulfilled")
      for (let s of d.value) {
        s.key = (
          label(s) +
          " " +
          s[0] +
          " " +
          id(s) +
          " HYG" +
          s[2] +
          " " +
          (systems[s[1]] || []).map((x) => x[0]).join(" ")
        )
          .replace(/\s/g, "")
          .toLowerCase();
        stars.push(s);
      }
  if (!stars.length || stars[0][2] !== 0) {
    $("code").textContent = "星表加载失败，请刷新";
    return;
  }
  $("count").textContent =
    stars.length.toLocaleString() +
    " 颗可选恒星" +
    (stars.length === 16111 ? " · HYG 4.1" : " · 部分数据未载入");
  gpu?.catalogue(stars, palette, color);
  home(true);
  if ($("born")) $("born").oninput();
  if (!$("searchBox").hidden) find();
  moving = 1;
}
load();

// Birth years stay in page memory only. Load a common index, never a year-specific URL.
const birthVisited = new Set();
let birthYear = "",
  birthRows = [],
  birthIndex = 0,
  nearbyStars;
function visitBirth(index, near = false) {
  if (!birthRows.length) return;
  birthIndex = (index + birthRows.length) % birthRows.length;
  $("panel").close();
  present();
  select(birthRows[birthIndex].s, near);
  displayBirth();
}
function displayBirth() {
  const { s, ly } = birthRows[birthIndex];
  birthVisited.add(s[2]);
  $("siblings").hidden = false;
  $("cohort").textContent = birthYear + " · " + (birthIndex + 1) + " / " + birthRows.length;
  $("previousStar").disabled = $("nextStar").disabled = birthRows.length === 1;
  $("facts").textContent =
    "约 " + ly.toFixed(2) + " 光年 · 此刻抵达的光，约在 " + birthYear + " 年出发。";
  if (s.gaia) {
    $("name").textContent = "Gaia DR3";
    $("sub").textContent = s.gaia;
    $("code").textContent = "LIGHT YEAR　/　同龄星光";
  }
}
$("previousStar").onclick = () => visitBirth(birthIndex - 1);
$("nextStar").onclick = () => visitBirth(birthIndex + 1);
$("cohort").onclick = () => openBirth(true);
function updateBirthday() {
  const active = !!birthRows.length;
  const cake = $("birthday");
  cake.setAttribute("aria-pressed", String(active));
  cake.title = active ? birthYear + " 年 · 退出同龄星光" : "与你同龄的星光";
  cake.setAttribute("aria-label", cake.title);
  $("wander").title = active ? "只在 " + birthYear + " 年的同龄星光中漫游" : "随光漫游";
}
$("birthday").onclick = () => {
  if (!birthRows.length) return openBirth(false);
  const showing = !$("siblings").hidden;
  if (trip) {
    flight = null;
    cancelTrip();
  }
  $("siblings").hidden = true;
  birthRows = [];
  birthVisited.clear();
  updateBirthday();
  if (showing) {
    $("facts").textContent = "距太阳 " + fmt(dist(selected)) + " 光年";
    if (selected.gaia) $("code").textContent = "GAIA DR3　/　近距恒星";
  }
  moving = 1;
};
// iOS can pan the visual viewport without resizing the layout viewport.
// Keep this dialog above the keyboard and its floating accessory bar.
function fitBirthDialog(input) {
  const panel = $("panel");
  const viewport = window.visualViewport;
  const events = new AbortController();
  const options = { signal: events.signal };
  function fit() {
    if (!panel.open || !input.isConnected) return;
    const height = viewport?.height ?? window.innerHeight;
    const mobile = window.matchMedia("(pointer: coarse), (max-width: 760px)").matches;
    const constrained = mobile || height < window.innerHeight;
    panel.classList.toggle("birth-mobile", constrained);
    panel.classList.toggle("birth-short", constrained && height < 460);
    panel.classList.toggle("birth-compact", constrained && height < 300);
    panel.style.setProperty("--birth-top", (viewport?.offsetTop ?? 0) + "px");
    panel.style.setProperty("--birth-height", height + "px");
    if (constrained && document.activeElement === input) {
      const row = input.parentElement.getBoundingClientRect();
      const box = panel.getBoundingClientRect();
      // Some iOS keyboards draw an accessory bar over the viewport edge.
      // Scroll only by the overlap, leaving the dialog centered.
      const clearance = Math.min(56, Math.max(0, (height - row.height) / 3));
      const bottom = Math.min(box.bottom, (viewport?.offsetTop ?? 0) + height - clearance);
      if (row.top < box.top) panel.scrollTop += row.top - box.top;
      else if (row.bottom > bottom) panel.scrollTop += row.bottom - bottom;
    }
  }
  viewport?.addEventListener("resize", fit, options);
  viewport?.addEventListener("scroll", fit, options);
  window.addEventListener("resize", fit, options);
  input.addEventListener("focus", fit, options);
  panel.addEventListener(
    "close",
    () => {
      events.abort();
      panel.classList.remove("birth-mobile", "birth-short", "birth-compact");
      panel.style.removeProperty("--birth-top");
      panel.style.removeProperty("--birth-height");
    },
    { once: true },
  );
  fit();
}
function openBirth(resume) {
  setClock(false);
  const date = Date.now(),
    year = new Date(date).getUTCFullYear();
  show(
    '<small>LIGHT YEARS　/　光行时间</small><h2>与你同龄的星光</h2><p>此刻抵达地球的光，哪一束在你出生那年出发？</p><label for="born">出生年份</label><div class="birth-entry"><input id="born" aria-label="出生年份" placeholder="四位年份" type="text" inputmode="numeric" maxlength="4" autocomplete="off"><button id="visit" disabled>进入探索 ↗</button></div><p id="summary" role="status"></p><div id="matches"></div><p class="note" id="scope"></p>',
  );
  const input = $("born"),
    list = $("matches"),
    summary = $("summary"),
    visit = $("visit");
  fitBirthDialog(input);
  input.value = birthYear;
  $("scope").textContent =
    "仅在本机计算，不保存年份。按 UTC 公历年和星表距离估算，距离误差可能跨年。匹配本站 HYG 与 160 光年内的 Gaia 记录，可能存在重复观测。";
  function filter() {
    const value = input.value.trim(),
      y = Number(value);
    list.replaceChildren();
    visit.disabled = true;
    if (!value) {
      summary.textContent = "";
      return;
    }
    if (!/^\d{4}$/.test(value) || y < year - 159 || y > year) {
      summary.textContent = "请输入 " + (year - 159) + " 至 " + year + " 年。";
      return;
    }
    if (!stars.length) {
      summary.textContent = "星表加载中…";
      return;
    }
    const records = birthMatches([...stars, ...(nearbyStars || [])], y, date);
    const selectIndex = (i) => {
      birthYear = value;
      birthRows = records;
      birthVisited.clear();
      updateBirthday();
      visitBirth(i);
    };
    summary.textContent = records.length
      ? y + " 年 · " + records.length + " 条匹配记录，按距离排列"
      : "当前星表中没有匹配记录。";
    if (!nearbyStars || stars.length < 16111) summary.textContent += "（仅已加载的星表）";
    visit.disabled = !records.length;
    visit.onclick = () =>
      selectIndex(resume && value === birthYear && birthIndex < records.length ? birthIndex : 0);
    records.forEach(({ s, ly }, i) => {
      const row = button("matches", label(s), () => selectIndex(i));
      if (s.gaia) row.title = "Gaia DR3 " + s.gaia;
      const d = document.createElement("span");
      d.textContent = ly.toFixed(3) + " 光年";
      row.append(d);
    });
  }
  input.oninput = filter;
  input.onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing && !visit.disabled) visit.click();
  };
  filter();
  if (!resume) {
    input.focus({ preventScroll: true });
    input.select();
  }
  if (!nearbyStars)
    fetch("./data/near.bin")
      .then((r) => r.arrayBuffer())
      .then((data) => {
        nearbyStars = nearby(data);
        if (input.isConnected) filter();
      })
      .catch(() => {
        if (input.isConnected) $("scope").textContent += " Gaia 索引未载入，仅筛选 HYG。";
      });
}
