import { dynamics } from "./passage.js";
let profile = null;
export function soundtrack() {
  return playing && bus && profile ? { energy: profile, offset: ac.currentTime - start } : null;
}
import library from "./library.js";
const el = (id) => document.getElementById(id);
let ac,
  output,
  wet,
  bus,
  token = 0,
  timer,
  playing = false,
  current,
  notes = [],
  index = 0,
  start = 0,
  used = new Set(),
  pausedAt = 0;
const piano = new Map();
function unlock() {
  if (!ac) {
    ac = new AudioContext();
    let limiter = ac.createDynamicsCompressor();
    limiter.threshold.value = -16;
    limiter.ratio.value = 6;
    limiter.connect(ac.destination);
    output = ac.createGain();
    output.gain.value = 0.31;
    output.connect(limiter);
    const reverb = ac.createConvolver(),
      ir = ac.createBuffer(2, Math.floor(ac.sampleRate * 3.25), ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      let v = ir.getChannelData(ch);
      for (let i = 0; i < v.length; i++)
        v[i] = (Math.random() * 2 - 1) * (1 - i / v.length) ** 3 * Math.min(1, i / 800);
    }
    reverb.buffer = ir;
    wet = ac.createGain();
    wet.gain.value = 0.32;
    wet.connect(reverb);
    reverb.connect(output);
  }
  if (ac.state !== "running") ac.resume().catch(() => {});
}
// Soft felt-piano model: paired detuned strings, inharmonic overtones and damper decay.
function key(n) {
  if (piano.has(n)) return piano.get(n);
  let f = 440 * 2 ** ((n - 69) / 12),
    sr = 24000,
    b = ac.createBuffer(1, sr * 5, sr),
    a = b.getChannelData(0);
  for (let h = 1; h <= 8; h++) {
    let freq = f * h * Math.sqrt(1 + 0.00012 * h * h);
    if (freq > 10500) break;
    let step = (2 * Math.PI * freq) / sr,
      damp = Math.exp(-(0.66 + f * 0.00092 + h * h * 0.09) / sr),
      amp = [0, 0.76, 0.31, 0.17, 0.064, 0.06, 0.025, 0.018, 0.007][h];
    for (let i = 0; i < a.length; i++) {
      a[i] += amp * (Math.sin(i * step) + 0.46 * Math.sin(i * step * 1.0013));
      amp *= damp;
    }
  }
  for (let i = 0; i < a.length; i++) a[i] *= Math.min(1, i / 230, (a.length - i) / 1800);
  piano.set(n, b);
  return b;
}
function strike([ms, n, d, v]) {
  const at = start + ms / 1000,
    source = ac.createBufferSource(),
    env = ac.createGain();
  source.buffer = key(n);
  source.connect(env);
  env.connect(bus);
  let vol =
    0.092 *
    Math.min(1.3, v / 82) *
    Math.min(1.1, Math.max(0.54, (n - 15) / 39)) *
    (1 + 0.065 * Math.sin(ms / 2750));
  env.gain.setValueAtTime(vol, at);
  env.gain.setTargetAtTime(0.00001, at + d / 1000 + 0.13, 0.24);
  source.start(at);
  source.stop(at + Math.min(5, d / 1000 + 1.65));
}
function stop() {
  token++;
  clearInterval(timer);
  if (bus) {
    let old = bus;
    old.gain.setTargetAtTime(0.0001, ac.currentTime, 0.12);
    setTimeout(() => old.disconnect(), 1100);
    bus = null;
  }
  playing = false;
  update();
}
function update() {
  el("audio").textContent = playing ? "Ⅱ" : "▷";
  el("audio").title = playing ? "暂停" : "播放";
  el("song").textContent = current?.name || "古典乐库 · 24 首";
  el("song").title = el("song").textContent;
  document
    .querySelectorAll("[data-piece]")
    .forEach((b) => b.classList.toggle("active", +b.dataset.piece === current?.i));
}
export async function play(piece = library[0], offset = 0) {
  unlock();
  stop();
  let keyToken = token;
  current = piece;
  pausedAt = offset;
  playing = true;
  update();
  try {
    let r = await fetch("./scores/" + piece.i + ".json");
    if (!r.ok) throw Error();
    let score = await r.json();
    if (keyToken !== token) return;
    profile = dynamics(score, piece.duration);
    notes = score;
    used.add(piece.i);
    bus = ac.createGain();
    bus.gain.value = 0;
    bus.gain.linearRampToValueAtTime(1, ac.currentTime + 1);
    bus.connect(output);
    bus.connect(wet);
    start = ac.currentTime + 0.3 - offset;
    index = notes.findIndex((n) => n[0] >= offset * 1000);
    if (index < 0) index = notes.length;
    function step() {
      let time = ac.currentTime - start;
      while (index < notes.length && notes[index][0] < (time + 0.5) * 1000) {
        let n = notes[index++];
        if (n[0] >= (time - 0.08) * 1000) strike(n);
      }
      if (time >= piece.duration) next();
    }
    timer = setInterval(step, 125);
    step();
  } catch (e) {
    if (keyToken === token) {
      stop();
      el("song").textContent = "乐谱加载失败 · 换一首";
    }
  }
}
let mood = "星夜";
export function scene(group) {
  mood = group;
}
function next() {
  if (used.size === library.length) used.clear();
  let pool = library.filter((x) => x !== current && !used.has(x.i)),
    match = pool.filter((x) => x.group === mood);
  if (match.length) pool = match;
  play(pool[Math.floor(Math.random() * pool.length)]);
}
export function initMusic(show) {
  el("audio").onclick = () => {
    if (playing) {
      if (bus) pausedAt = Math.max(0, ac.currentTime - start);
      stop();
    } else play(current, pausedAt);
  };
  el("skip").onclick = next;
  el("song").onclick = () => {
    show(
      '<small>NOCTURNE　/　24</small><h2>旅途中的钢琴</h2><p>约 77 分钟 · 自动换曲，同轮随机不重复。点曲名播放，点年份查看公版底谱的 Mutopia 排印本。浏览器合成演奏。</p><label>音量　<input type="range" min="0" max="0.7" step=".01" id="volume"></label><div id="pieces"></div>',
    );
    el("volume").value = output?.gain.value ?? 0.31;
    el("volume").oninput = (e) => {
      unlock();
      output.gain.setTargetAtTime(+e.target.value, ac.currentTime, 0.04);
    };
    for (let group of ["启程", "远行", "星夜", "归途"]) {
      let title = document.createElement("h3");
      title.textContent = group;
      el("pieces").append(title);
      for (let x of library.filter((x) => x.group === group)) {
        let row = document.createElement("div"),
          b = document.createElement("button"),
          a = document.createElement("a");
        b.dataset.piece = x.i;
        b.textContent = x.name;
        b.onclick = () => play(x);
        a.textContent = x.edition.match(/\d{4}/)[0] + " ↗";
        a.title = x.edition;
        a.href = x.source;
        a.target = "_blank";
        a.rel = "noopener";
        row.append(b, a);
        el("pieces").append(row);
      }
    }
    update();
  };
  update();
  // Start only when the browser actually allows sound. A manual choice cancels the pending autoplay.
  if (!window.AudioContext) return;
  const listeners = new AbortController();
  const opts = { signal: listeners.signal };
  function attempt(e) {
    if (token || playing) {
      listeners.abort();
      return;
    }
    if (e?.target?.closest?.("#audio,#skip,[data-piece]")) return;
    unlock();
    if (ac.state === "running") {
      listeners.abort();
      play();
    }
  }
  unlock();
  ac.addEventListener(
    "statechange",
    () => {
      if (ac.state === "running") attempt();
    },
    opts,
  );
  for (const type of ["pointerdown", "touchend", "keydown", "click"])
    document.addEventListener(type, attempt, opts);
  if (ac.state === "running") attempt();
}
export function remaining() {
  if (!playing || !current) return 0;
  return current.duration - (bus ? Math.max(0, ac.currentTime - start) : pausedAt);
}
