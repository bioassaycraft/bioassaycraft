import { system, names, bodies } from "./solar.js";
import { land, place } from "./ground.js";
import { facePlace, factor, earthCenter } from "./earth.js";
import { earth, initEarth, turn, magnify, resetEarth } from "./earth.js";
import { initMusic, scene, remaining } from "./music.js";
let homeMode = true,
  transition = 0,
  trip = 0,
  leg = 0,
  visited = new Set(),
  isAuto = false,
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
  id = (s) => (s[1] ? "HIP " + s[1] : "HYG " + s[2]),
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
onresize = resize;
resize();
let solar = false,
  drifting = false,
  delta = 0,
  systems = {},
  velReady = true;
const planetUI = system(
  () => home(),
  () => space(),
  show,
);
let lastMode = "earth",
  looking = false;
function mode(next) {
  looking = false;
  if (next !== lastMode && canvas.width && selected) {
    const preview = document.createElement("canvas");
    preview.className = "handover";
    preview.width = canvas.width;
    preview.height = canvas.height;
    preview.getContext("2d").drawImage(canvas, 0, 0);
    canvas.after(preview);
    const animation = preview.animate(
      [
        { opacity: 1, transform: "scale(1)" },
        { opacity: 0, transform: next === "earth" ? "scale(1.22)" : "scale(.82)" },
      ],
      {
        duration: matchMedia("(prefers-reduced-motion:reduce)").matches ? 0 : 850,
        easing: "ease-in-out",
        fill: "forwards",
      },
    );
    animation.finished.then(() => preview.remove());
  }
  lastMode = next;
  solar = next === "solar";
  drifting = false;
  $("drift").textContent = "漂浮";
  document.body.classList.toggle("solar", solar);
  document.body.classList.toggle("space", next === "space");
  for (let k of ["system", "galaxy", "ground"])
    $(k).classList.toggle(
      "active",
      k === { solar: "system", space: "galaxy", earth: "ground" }[next],
    );
}
function space() {
  if (!stars.length) return;
  select(stars[0]);
  flight.end = 40;
}
function solarView(i = -1) {
  if (!stars.length) return;
  cancelTrip();
  mode("solar");
  homeMode = false;
  transition = 0;
  flight = null;
  center = [0, 0, 0];
  scale = goal = 0.00035;
  selected = stars[0];
  document.body.classList.remove("earth");
  planetUI.choose(i);
  moving = 1;
}
$("ground").onclick = () => {
  if (stars.length) {
    if (!homeMode) home();
    land(show, () => home());
  }
};
$("system").onclick = () => solarView();
$("galaxy").onclick = space;
$("drift").onclick = () => {
  if (!stars.length) return;
  if (drifting) {
    drifting = false;
    $("drift").textContent = "漂浮";
    $("facts").textContent = "点选星光，或继续向前漂浮。";
    return;
  }
  if (homeMode || solar) {
    space();
    scale = goal = 5;
    center = [0, 0, 0];
  }
  cancelTrip();
  flight = null;
  looking = false;
  drifting = true;
  $("drift").textContent = "停下";
  $("facts").textContent = "向前漂浮 · 拖动转向，缩放调速";
};
function shiftYears() {
  looking = false;
  delta = +$("shift").value;
  for (let s of stars)
    if (s.vel) for (let j = 0; j < 3; j++) s[3 + j] = s.origin[j] + (delta * s.vel[j]) / 1e8;
  if (selected && !homeMode && !solar) {
    flight = null;
    center = pos(selected);
    drifting = false;
    $("drift").textContent = "漂浮";
    $("facts").textContent = selected[2]
      ? "距太阳 " + fmt(dist(selected)) + " 光年 · 线性推演"
      : "太阳系原点 · " + (delta ? "恒星线性推演" : "星表位置");
  }
  $("period").textContent = delta ? (delta > 0 ? "+" : "") + delta + " 年 · 推演" : "恒星历元";
  moving = 1;
}
$("shift").oninput = () => {
  cancelTrip();
  shiftYears();
};
$("zero").onclick = () => {
  cancelTrip();
  $("shift").value = 0;
  shiftYears();
};
function select(s, near = false) {
  mode("space");

  if (!isAuto) cancelTrip();
  if (homeMode) transition = 0;
  homeMode = false;
  document.body.classList.remove("earth");
  scene(near ? "星夜" : "远行");
  $("details").textContent = "观测资料";
  $("sub").style.display = "";
  $("fly").style.display = "";

  selected = s;
  flight = {
    from: center.slice(),
    to: pos(s),
    start: performance.now(),
    duration: isAuto ? 8000 : 3400,
    zoom: scale,
    end: near ? 0.0005 : Math.max(4, Math.min(55, dist(s) * 0.18 + 6)),
  };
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
  clearTimeout(trip);
  trip = 0;
  leg = 0;
  $("wander").textContent = "随光漫游";
}
function home(initial = false) {
  if (!stars.length) return;
  cancelTrip();
  resetEarth();
  select(stars[0]);
  homeMode = true;
  mode("earth");
  const saved = place();
  if (saved) facePlace(saved.lat, saved.lng);
  scene("归途");
  document.body.classList.add("earth");
  $("code").textContent = "EARTH　/　太阳系 · 第三颗行星";
  $("name").textContent = "地球";
  $("sub").textContent = saved?.name || "Home";
  $("facts").textContent = "从这里出发，也可以随时回来。";
  $("fly").style.display = "none";
  $("details").textContent = "此刻的地球";
  transition = initial ? 0 : performance.now() + 3000;
  if (initial) {
    flight = null;
    scale = goal = 0.00036;
    center = [0, 0, 0];
  } else {
    flight.end = 0.00036;
    flight.duration = 3000;
  }
  moving = 1;
}
function wander() {
  if (!stars.length) return;
  if (trip) {
    cancelTrip();
    return;
  }
  if (delta) {
    $("shift").value = 0;
    shiftYears();
  }
  const seconds = remaining();
  const length = seconds >= 38 ? seconds - 4 : 102;
  const total = Math.max(1, Math.round(length / 34));
  const section = (length * 1000) / total;
  const names = [];
  let pool = stars.filter(
    (s) => s[0] && s[2] && s !== selected && s[0].match(/^[A-Z][a-z]/) && dist(s) < 1800,
  );
  const journey = () => {
    if (leg === total) {
      home();
      $("facts").textContent = "欢迎回家。刚才经过了 " + names.length + " 颗恒星。";
      return;
    }
    let choices = pool.filter((s) => !visited.has(s[2]));
    if (!choices.length) {
      visited.clear();
      choices = pool;
    }
    let s = choices[Math.floor(Math.random() * choices.length)];
    visited.add(s[2]);
    names.push(label(s));
    leg++;
    isAuto = true;
    select(s);
    isAuto = false;
    scene(leg === 1 ? "启程" : "远行");
    $("wander").textContent = "停留 · " + leg + "/" + total;
    $("facts").textContent = "距家 " + fmt(dist(s)) + " 光年　·　" + s[7];
    trip = setTimeout(() => {
      isAuto = true;
      select(s, true);
      isAuto = false;
      let y = new Date().getFullYear() - Math.round(dist(s));
      $("facts").textContent = "今天抵达地球的星光，约在 " + y + " 年出发。";
      trip = setTimeout(journey, section * 0.58);
    }, section * 0.42);
  };
  journey();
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
  const pi = names.findIndex((n, i) => n === q || bodies[i].toLowerCase() === q);
  if (pi >= 0) {
    button("results", names[pi] + " · 太阳系", () => {
      solarView(pi);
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
    `<small>CHRONOS　/　03</small><h2>穿行于邻近恒星之间</h2><p>地表可保存家的坐标。用右上角放大镜搜天体，或在太阳系中点选行星跟随，再点看近景。星海中点漂浮可直接航行。点「随光漫游」从地球出发。若当前乐曲余时至少 38 秒，航程按出发时的余时安排，不随中途暂停或切歌重排。否则随机造访三颗恒星，约 105 秒后回家。点「停留」结束自动航程。点播放键开启音乐，点曲名打开乐库。滑动改变视角，双指或滚轮缩放。点选星光，或输入星名和编号。飞近后看到的恒星表面是艺术模拟。静观时轻触空白处可恢复。</p><p>来自 David Nash / Astronomy Nexus 的 HYG v4.1。选取距离小于 50 秒差距、视星等不超过 6.5 或有专名的星，剔除距离占位值。以 J2000 为基准，按 HYG 速度分量做匀速直线推演，缺失径向速度及长期引力扰动会影响结果。颜色和大小为示意。越远的区域越不完整。</p><a href="https://github.com/astronexus/HYG-Database" target="_blank" rel="noopener">HYG 原始数据 ↗</a><a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">星表 CC BY-SA 4.0 ↗</a><br><a href="./orrery/">开启第一代太阳系仪 →</a>`,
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
  if (solar) return planetUI.details();
  if (homeMode) {
    show(
      '<small>BLUE MARBLE　/　HOME</small><h2>此刻的地球</h2><p>晨昏线按当前 UTC 时间近似计算。拖动旋转地球，双指或滚轮放大。初始视角朝向东亚。</p><p>地表采用 NASA Blue Marble，夜间灯光来自 2016 年 Black Marble。云层是历史云图的模拟漂移，地球大小与自转速度作了艺术处理，未接入实时气象。</p><a href="https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/" target="_blank" rel="noopener">NASA 夜间灯光 ↗</a><a href="./orrery/">太阳系仪 →</a>',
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
      $("drift").textContent = "漂浮";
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
  if (!s[2])
    button("more", "查看太阳系", () => {
      $("panel").close();
      solarView();
    });
};
function zoom(k) {
  if (solar) {
    planetUI.zoom(k);
    return;
  }
  if (homeMode) {
    if (k > 1 && factor() < 0.55) {
      solarView(2);
      return;
    }
    if (k < 1 && factor() >= 3.99) {
      land(show, () => home());
      return;
    }
    magnify(k);
    return;
  }
  cancelTrip();
  if (flight) {
    center = pos(selected);
    flight = null;
  }
  goal = Math.max(0.00035, Math.min(5500, goal * k));
  moving = 1;
}
$("plus").onclick = () => zoom(0.45);
$("minus").onclick = () => zoom(2.2);
$("home").onclick = () => home();
$("fly").onclick = () => (solar ? planetUI.fly() : selected && select(selected, !travel));
function toggle() {
  quiet = !quiet;
  document.body.classList.toggle("quiet", quiet);
  moving = 1;
}
$("mute").onclick = toggle;
onkeydown = (e) => {
  if (e.key === "Escape" && quiet) toggle();
};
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
  if (solar) {
    planetUI.drag(dx, dy);
    return;
  }
  if (homeMode) {
    turn(dx, dy);
    return;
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
  if (solar) return planetUI.pick(e.x, e.y);
  if (homeMode) return;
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
let lastEarth = 0;
function draw(ms) {
  requestAnimationFrame(draw);
  if (!selected || ms - last < 23) return;
  let dt = Math.min(65, ms - last);
  last = ms;
  if (flight) {
    let f = flight,
      q = Math.min(1, Math.max(0, ms - f.start) / f.duration),
      k = q * q * (3 - 2 * q);
    center = f.to.map((v, i) => v * k + f.from[i] * (1 - k));
    scale = goal =
      f.zoom * (f.end / f.zoom) ** k +
      Math.hypot(...f.to.map((v, i) => v - f.from[i])) * Math.sin(k * Math.PI) * 0.45;
    if (q === 1) flight = null;
    moving = 1;
  }
  if (Math.abs(goal - scale) > scale * 0.0001) {
    scale += (goal - scale) * 0.15;
    moving = 1;
  }
  if (homeMode && planetReady && ms - lastEarth > 65) {
    moving = 1;
    lastEarth = ms;
  }
  if ((quiet || trip) && !touches.size) {
    yaw += dt * 0.000042;
    moving = 1;
  }
  if (drifting && !$("panel").open) {
    let step = dt * 0.00017 * Math.max(2, scale);
    center[0] += Math.sin(yaw) * Math.cos(pitch) * step;
    center[1] += Math.cos(yaw) * Math.cos(pitch) * step;
    center[2] += Math.sin(pitch) * step;
    moving = 1;
  }
  if (solar) moving = 1;
  if (!moving) return;
  moving = 0;
  let sy = Math.sin(yaw),
    cyaw = Math.cos(yaw),
    sp = Math.sin(pitch),
    cp = Math.cos(pitch),
    focal = Math.min(w, h) * 1.03;
  ctx.fillStyle = "#030711";
  ctx.fillRect(0, 0, w, h);
  let halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.7);
  halo.addColorStop(0, "#101e33");
  halo.addColorStop(1, "#01030a");
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, w, h);
  points.length = 0;
  let labels = [],
    disc;
  for (let s of stars) {
    if ((solar || homeMode || transition > ms) && s[2] === 0) continue;
    let x = s[3] - center[0],
      y = s[4] - center[1],
      z = s[5] - center[2],
      v = x * sy + y * cyaw,
      d = scale + v * cp + z * sp;
    if (d < 0.00001) continue;
    let X = cx + (focal * (x * cyaw - y * sy)) / d,
      Y = cy - (focal * (z * cp - v * sp)) / d;
    if (X < 0 || X > w || Y < 0 || Y > h) continue;
    s.x = X;
    s.y = Y;
    points.push(s);
    let sep = Math.hypot(x * cyaw - y * sy, z * cp - v * sp, d),
      mag = s[6] + 5 * Math.log10(sep / 32.6156);
    let r = Math.min(36, Math.max(1.65, 14 * Math.pow(0.79, mag)));
    if (s === selected && sep < 0.011 && !homeMode && !looking) {
      disc = [s, X, Y, Math.max(8, Math.min(w, h) * 0.16 * (0.0005 / sep) ** 0.65)];
      continue;
    }
    if (s === (looking ? stars[0] : selected)) r = Math.max(24, r);
    ctx.globalAlpha = Math.max(0.21, Math.min(1, 1.4 - mag * 0.092));
    ctx.drawImage(sprite[color(s)], X - r, Y - r, r * 2, r * 2);
    if (s === (looking ? stars[0] : selected) || cn[s[0]] || (s[0] && r > 10)) labels.push(s);
  }
  ctx.globalAlpha = 1;
  if (solar) {
    planetUI.tick(ctx, w, h, cx, cy, dt, quiet, touches.size);
    return;
  }
  if (disc) {
    surface(...disc);
    points = points.filter(
      (p) => p === selected || Math.hypot(p.x - disc[1], p.y - disc[2]) > disc[3],
    );
    labels = labels.filter((p) => Math.hypot(p.x - disc[1], p.y - disc[2]) > disc[3] + 35);
  }
  if (homeMode) {
    const phase = homeMode
      ? Math.min(1, Math.max(0, 1 - (transition - ms) / 1400))
      : Math.max(0, (transition - ms) / 1200);
    if (phase > 0) {
      ctx.save();
      ctx.globalAlpha = phase;
      earth(
        ctx,
        cx,
        cy,
        Math.min(w, h) * (w < 760 ? 0.35 : 0.296) * (0.5 + 0.5 * phase),
        ms,
        touches.size,
      );
      ctx.restore();
    }
  }
  if (!quiet && !homeMode && !drifting) {
    labels.sort((a, b) => (a === selected ? -1 : b === selected ? 1 : !!cn[b[0]] - !!cn[a[0]]));
    let boxes = [];
    ctx.font = "12px system-ui";
    for (let s of labels) {
      let x = s.x,
        y = s.y;
      if (s === selected && disc) continue;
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
  $("dist").textContent = drifting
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
    " 颗恒星" +
    (stars.length === 16111 ? " · HYG 4.1" : " · 部分数据未载入");
  home(true);
  if (!$("searchBox").hidden) find();
  moving = 1;
}
load();
