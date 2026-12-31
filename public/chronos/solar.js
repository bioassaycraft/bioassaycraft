// ICRF equatorial coordinates -> J2000 ecliptic. Distances in au, time in UTC.
const A = globalThis.Astronomy,
  rotation = A.Rotation_EQJ_ECL(),
  day = 86400000;
export const bodies = [
  "Mercury",
  "Venus",
  "Earth",
  "Mars",
  "Jupiter",
  "Saturn",
  "Uranus",
  "Neptune",
  "Moon",
];
export const names = ["水星", "金星", "地球", "火星", "木星", "土星", "天王星", "海王星", "月球"];
const semis = [0.3871, 0.7233, 1, 1.5237, 5.2029, 9.537, 19.19, 30.07, 0.00257];
const periods = [87.969, 224.701, 365.256, 686.98, 4332.59, 10759.22, 30688.5, 60182, 27.32166];
const radii = [2439.7, 6051.8, 6371, 3389.5, 69911, 58232, 25362, 24622, 1737.4];
const colors = [
  "#cdbba9",
  "#f8c071",
  "#8acfee",
  "#f58252",
  "#ffd1a0",
  "#e9cf9a",
  "#82dade",
  "#5478ed",
  "#d3d6da",
];
const $ = (id) => document.getElementById(id);
export function vector(i, ms) {
  const date = new Date(ms),
    v = A.RotateVector(rotation, i === 8 ? A.GeoMoon(date) : A.HelioVector(bodies[i], date));
  return [v.x, v.y, v.z];
}
let sphere,
  gl,
  program,
  textureIndex = -1,
  loaded = [],
  maps = [];
function init() {
  sphere = document.createElement("canvas");
  sphere.width = sphere.height = 640;
  gl = sphere.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) return;
  program = gl.createProgram();
  function shader(type, body) {
    let s = gl.createShader(type);
    gl.shaderSource(s, "#version 300 es\n" + body);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program, s);
  }
  shader(
    gl.VERTEX_SHADER,
    `out vec2 p;
 void main(){p=vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.-1.;gl_Position=vec4(p,0.,1.);}`,
  );
  shader(
    gl.FRAGMENT_SHADER,
    `precision highp float;
 in vec2 p; uniform sampler2D tex;uniform vec3 view;out vec4 frag;
 void main(){
 float d=dot(p,p);if(d>1.){frag=vec4(0.);return;}
 vec3 n=vec3(p,sqrt(1.-d));
 float s=sin(view.y),c=cos(view.y);
 vec3 v=vec3(n.x,n.y*c+n.z*s,n.z*c-n.y*s);
 vec2 uv=vec2(atan(v.x,v.z)/6.2831853+.5+view.x,.5-asin(clamp(v.y,-1.,1.))/3.14159265);
 vec3 col=texture(tex,uv).rgb;
 vec3 sun=normalize(vec3(cos(view.z),.28,sin(view.z)));
 float diffuse=dot(n,sun);
 float rim=pow(1.-n.z,3.);
 col=col*(.065+1.14*sqrt(max(0.,diffuse)))+rim*vec3(.25,.36,.47)*(.13+smoothstep(-.1,.45,diffuse));
 frag=vec4(col,1.-smoothstep(.993,1.,d));}`,
  );
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error("shader");
  gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}
function portrait(ctx, i, x, y, r, u, v) {
  if (!sphere)
    try {
      init();
    } catch {
      gl = null;
    }
  if (!maps[i]) {
    const im = (maps[i] = new Image());
    im.onload = () => {
      loaded[i] = true;
    };
    im.src =
      i === 2
        ? "./earth/day.webp"
        : "./planets/" + (i === 1 ? "venus_atmosphere" : bodies[i].toLowerCase()) + ".webp";
  }
  function ring(a, b) {
    if (i !== 5) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.27);
    for (let j = 0; j < 95; j++) {
      if (j > 64 && j < 70) continue;
      ctx.strokeStyle =
        "rgba(222,201,162," + (0.32 + 0.23 * Math.sin(j * 2) + 0.13 * Math.cos(j / 4)) + ")";
      ctx.lineWidth = r * 0.014;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * (1.24 + j * 0.0105), r * (1.24 + j * 0.0105) * 0.255, 0, a, b);
      ctx.stroke();
    }
    ctx.restore();
  }
  ring(Math.PI, 2 * Math.PI);
  if (loaded[i] && gl && !gl.isContextLost()) {
    if (textureIndex !== i) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, maps[i]);
      textureIndex = i;
    }
    gl.uniform3f(gl.getUniformLocation(program, "view"), u, v, 2.24 + Math.sin(u * 6.28) * 0.65);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    ctx.save();
    ctx.translate(x, y);
    if (i === 5) ctx.rotate(-0.27);
    ctx.drawImage(sphere, -r, -r, 2 * r, 2 * r);
    ctx.restore();
  } else {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = colors[i];
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    if (loaded[i]) {
      let im = maps[i],
        dx = x - 2 * r - (((u % 1) + 1) % 1) * 4 * r;
      ctx.drawImage(im, dx, y - r, 4 * r, 2 * r);
      ctx.drawImage(im, dx + 4 * r, y - r, 4 * r, 2 * r);
    }
    let l = ctx.createRadialGradient(x - r * 0.46, y - r * 0.29, r * 0.28, x, y, r);
    l.addColorStop(0, "#02061700");
    l.addColorStop(1, "#010410e8");
    ctx.fillStyle = l;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    ctx.restore();
  }
  ring(0, Math.PI);
}
export function system(onEarth, onStars, show) {
  let time = Date.now(),
    target = -1,
    near = false,
    angle = 0.44,
    tilt = 0.82,
    unit = false,
    zoom = 1,
    focus = [0, 0, 0],
    hit = [],
    paths,
    epoch,
    u = 0,
    v = 0.12,
    ease = 0;
  const compress = (p, i) =>
    p.map(
      (n) =>
        n * (unit ? 1 / 31 : [0.125, 0.22, 0.32, 0.43, 0.56, 0.704, 0.852, 1, 0.056][i] / semis[i]),
    );
  function rebuild() {
    epoch = time;
    paths = periods.map((p, i) =>
      Array.from({ length: 151 }, (_, k) => compress(vector(i, time + (p * day * k) / 150), i)),
    );
  }
  let change = 0;
  function choose(i, close = false) {
    change = performance.now();
    target = i;
    near = close && i >= 0;
    zoom = near ? 1 : i < 0 ? 1 : unit ? Math.min(52, 19 / semis[i]) : 1.45;
    u = 0;
    v = 0.12;
    $("code").textContent =
      i < 0
        ? "SOL　/　日心黄道坐标"
        : (near ? "表面示意" : "轨道跟随") + "　/　" + bodies[i].toUpperCase();
    $("name").textContent = i < 0 ? "太阳系" : names[i];
    $("sub").textContent = i < 0 ? "Solar System" : bodies[i];
    $("facts").textContent =
      i < 0
        ? "点选行星跟随，再次点选查看近景。"
        : (i === 8 ? "绕地球 " : "绕太阳 ") +
          periods[i].toLocaleString() +
          " 天　·　半径 " +
          radii[i].toLocaleString() +
          " km";
    $("fly").style.display = "";
    $("fly").textContent = i < 0 ? "飞向星海" : near ? "看轨道" : "看近景";
    $("details").textContent = i === 2 ? "回到地球" : "轨道资料";
    for (let el of $("picks").children)
      el.classList.toggle("active", el.textContent === (names[i] || "全景"));
  }
  function tick(ctx, w, h, x, y, dt, quiet, dragging) {
    let rate = +$("rate").value;
    if (rate === -1) time = Date.now();
    else time += (dt * rate * day) / 1000;
    if (time > Date.UTC(2201, 0, 1)) {
      time = Date.UTC(2200, 11, 31);
      $("rate").value = "0";
    }
    if (!paths || Math.abs(time - epoch) > day * 365 * 10) rebuild();
    let raw = bodies.map((_, i) => vector(i, time)),
      pos = raw.map(compress);
    pos[8] = pos[8].map((n, j) => n + pos[2][j]);
    let desired = pos[target] || [0, 0, 0];
    focus = focus.map((n, j) => n + 0.085 * (desired[j] - n));
    let size = Math.min(w * 0.424, (h * 0.365) / Math.max(0.56, Math.sin(tilt))) * zoom;
    function project(p) {
      let [a, b, c] = p.map((n, j) => n - focus[j]);
      return [
        x + size * (a * Math.cos(angle) - b * Math.sin(angle)),
        y -
          size *
            ((a * Math.sin(angle) + b * Math.cos(angle)) * Math.sin(tilt) + c * Math.cos(tilt)),
      ];
    }
    ease = near ? Math.min(1, Math.max(0, (performance.now() - change) / 850)) : 0;
    ctx.save();
    ctx.globalAlpha = near ? 1 - ease : 1;
    hit = [];
    ctx.lineWidth = 0.95;
    paths.forEach((path, i) => {
      ctx.strokeStyle = i === target ? "#ffdfaeb0" : "#a3cdec54";
      ctx.beginPath();
      for (let p of path) ctx.lineTo(...project(i === 8 ? p.map((n, j) => n + pos[2][j]) : p));
      ctx.stroke();
    });
    const center = project([0, 0, 0]);
    const glow = ctx.createRadialGradient(...center, 0, ...center, 68);
    glow.addColorStop(0, "#ffffea");
    glow.addColorStop(0.12, "#ffcf7a");
    glow.addColorStop(0.23, "#ff993f62");
    glow.addColorStop(1, "#ff983000");
    ctx.fillStyle = glow;
    ctx.fillRect(center[0] - 68, center[1] - 68, 136, 136);
    let boxes = [];
    pos.forEach((p, i) => {
      let [sx, sy] = project(p),
        r = [3, 5, 6, 4, 10, 8, 6, 6, 2][i] * (i === target ? 1.4 : 1);
      hit.push([sx, sy]);
      ctx.fillStyle = colors[i];
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
      if (
        !quiet &&
        (!unit || zoom > 9 || i > 3 || target === i) &&
        !boxes.some(([a, b]) => Math.abs(a - sx) < 42 && Math.abs(b - sy) < 20)
      ) {
        boxes.push([sx, sy]);
        ctx.font = "12px system-ui";
        ctx.fillStyle = "#e3e9f2";
        ctx.fillText(names[i], sx + 9, sy - 8);
      }
    });
    ctx.restore();
    if (near) {
      if (!dragging) u += dt * 0.000012;
      ctx.save();
      ctx.globalAlpha = ease;
      portrait(
        ctx,
        target,
        x,
        y,
        Math.min(w, h) * (target === 5 ? 0.182 : 0.268) * zoom * (0.25 + 0.75 * ease),
        u,
        v,
      );
      ctx.restore();
    }
    let stamp = new Date(time).toISOString().slice(0, 10);
    if (document.activeElement !== $("epoch") && $("epoch").value !== stamp)
      $("epoch").value = stamp;
    $("dist").textContent =
      target < 0
        ? (unit ? "轨道距离等比" : "轨道间距压缩") + " · UTC"
        : target === 8
          ? Math.round(Math.hypot(...raw[8]) * 149597870.7).toLocaleString() + " km · 地心"
          : Math.hypot(...raw[target]).toFixed(4) + " AU · 日心";
  }
  $("rate").onchange = () => {
    if ($("rate").value === "-1") {
      time = Date.now();
      paths = null;
    }
  };
  $("epoch").onchange = (e) => {
    if (e.target.value && e.target.validity.valid) {
      time = e.target.valueAsNumber;
      $("rate").value = "0";
      paths = null;
    }
  };
  $("metric").onclick = () => {
    unit = !unit;
    paths = null;
    $("metric").textContent = unit ? "等比" : "压缩";
    choose(-1);
  };
  for (let [i, n] of ["全景", ...names].entries()) {
    let b = document.createElement("button");
    b.textContent = n;
    b.onclick = () => choose(i - 1, target === i - 1 && !near);
    $("picks").append(b);
  }
  return {
    tick,
    choose,
    zoom(k) {
      if (k > 1 && near && zoom < 0.61) {
        choose(target);
        return;
      }
      if (k > 1 && !near && zoom < 0.52) {
        onStars();
        return;
      }
      if (k < 1 && !near && target >= 0 && zoom >= 3) {
        if (target === 2) onEarth();
        else choose(target, true);
        return;
      }
      zoom = Math.max(0.3, Math.min(near ? 2.5 : 95, zoom / k));
    },
    drag(a, b) {
      if (near) {
        u -= a * 0.001;
        v = Math.min(1.5, Math.max(-1.5, v + b * 0.005));
      } else {
        angle += a * 0.005;
        tilt = Math.max(0.12, Math.min(1.57, tilt + b * 0.005));
      }
    },
    pick(x, y) {
      if (near) return;
      let ds = hit.map(([a, b]) => Math.hypot(a - x, b - y)),
        d = Math.min(...ds);
      if (d < 24) {
        let i = ds.indexOf(d);
        choose(i, i === target);
      }
    },
    fly() {
      if (target < 0) onStars();
      else choose(target, !near);
    },
    details() {
      if (target === 2) return onEarth();
      show(
        '<small>ORBIT　/　UTC</small><h2>怎样读这张轨道图</h2><p>日期与日心距离来自 Astronomy Engine 星历模型。月球采用地心位置。轨道线按一个近似公转周期采样，跟随相机有缓动。压缩模式分开展示不同轨道，等比模式保持距离比例，两者都放大了天体。</p><p>近景使用 Solar System Scope 纹理，经过缩放、压缩和模拟光照。自转速度、光照与环带只作展示。时间加速仅作用于轨道。</p><a href="https://www.solarsystemscope.com/textures/" target="_blank" rel="noopener">纹理来源 ↗</a><a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0 ↗</a><a href="./orrery/">经典太阳系仪 ↗</a>',
      );
    },
  };
}
