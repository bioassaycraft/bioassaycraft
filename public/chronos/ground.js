import { earthCenter } from "./earth.js";
const $ = (id) => document.getElementById(id);
export function place() {
  try {
    const p = JSON.parse(localStorage.getItem("chronos.place"));
    if (
      p &&
      Number.isFinite(p.lat) &&
      Number.isFinite(p.lng) &&
      Math.abs(p.lat) <= 85 &&
      Math.abs(p.lng) <= 180
    )
      return p;
  } catch {}
}
export function land(show, onHome) {
  const saved = place(),
    [y, x] = earthCenter();
  show(
    `<small>HOME　/　地表</small><h2>在地球上留一个坐标</h2><div id="landbar"><input id="yl" aria-label="纬度" type="number" step="any" min="-85" max="85"><input id="xl" aria-label="经度" type="number" step="any" min="-180" max="180"><button id="locate">定位</button><button id="jump">我的家</button></div>
 <div id="map"></div><div id="mapmsg">拖动地图，让十字对准目的地。坐标只保存在这台设备；地图服务会收到当前区域的请求。</div>
 <div id="sets"><input id="place" placeholder="地点昵称" maxlength="24"><button id="set">设为家</button><button id="forget">清除</button><button id="google">Google 3D</button><a id="external" target="_blank" rel="noopener noreferrer">Google Earth ↗</a></div>
 <div id="googleform" hidden>可选 · 仅输入已限制来源和 Maps JavaScript API 的浏览器密钥。Google 按账号用量计费，本页不保存密钥。<input id="gkey" type="password" autocomplete="off" placeholder="浏览器 API Key"><button id="go3">载入三维地图</button></div>`,
    true,
  );
  const map = L.map("map", { attributionControl: true, zoomControl: true }).setView(
    [y, x],
    saved ? 10 : 4,
  );
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution:
      '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  })
    .addTo(map)
    .on("tileerror", () => {
      if ($("mapmsg"))
        $("mapmsg").textContent = "地图瓦片暂未加载，请稍后重试。仍可直接填写坐标后保存。";
    });
  let valid = true;
  function sync() {
    if (!valid) return;
    let { lat, lng } = map.getCenter().wrap();
    $("xl").value = lng.toFixed(5);
    $("yl").value = lat.toFixed(5);
    $("external").href =
      "https://earth.google.com/web/@" + lat + "," + lng + ",0a,4000d,35y,0h,45t,0r";
  }
  map.on("moveend", sync);
  sync();
  $("panel").addEventListener(
    "close",
    () => {
      valid = false;
      map.remove();
    },
    { once: true },
  );
  $("place").value = saved?.name || "";
  function fields() {
    if (!$("yl").value || !$("xl").value || !$("yl").checkValidity() || !$("xl").checkValidity()) {
      $("mapmsg").textContent = "纬度 −85 至 85，经度 −180 至 180";
      return;
    }
    return [+$("yl").value, +$("xl").value];
  }
  $("locate").onclick = () => {
    let v = fields();
    if (v) map.setView(v, 14, { animate: false });
  };
  $("jump").onclick = () => {
    let p = place();
    if (p) map.setView([p.lat, p.lng], 15, { animate: false });
    else $("mapmsg").textContent = "还没有保存地点";
  };
  $("forget").onclick = () => {
    try {
      localStorage.removeItem("chronos.place");
    } catch {
      $("mapmsg").textContent = "浏览器禁止本地存储";
      return;
    }
    $("place").value = "";
    $("mapmsg").textContent = "已清除本机位置";
  };
  $("set").onclick = () => {
    let v = fields();
    if (!v) return;
    try {
      localStorage.setItem(
        "chronos.place",
        JSON.stringify({ lat: v[0], lng: v[1], name: $("place").value.trim() || "家" }),
      );
    } catch {
      $("mapmsg").textContent = "浏览器禁止本地存储";
      return;
    }
    $("panel").close();
    onHome();
  };
  $("google").onclick = () => {
    $("googleform").hidden = !$("googleform").hidden;
    $("googleform").scrollIntoView({ block: "nearest" });
  };
  $("go3").onclick = async () => {
    const v = fields(),
      key = $("gkey").value.trim();
    if (!v || (!key && !window.google?.maps?.importLibrary)) return;
    $("gkey").value = "";
    $("go3").disabled = true;
    const fail = () => {
      if (valid) {
        $("mapmsg").textContent = "Google 3D 未能加载，请检查密钥、授权及 WebGL。";
        $("go3").disabled = false;
      }
    };
    try {
      window.gm_authFailure = fail;
      if (!window.google?.maps?.importLibrary)
        await new Promise((ok, no) => {
          let s = document.createElement("script");
          s.onload = ok;
          s.onerror = no;
          s.src = "https://maps.googleapis.com/maps/api/js?v=weekly&key=" + encodeURIComponent(key);
          document.head.append(s);
        });
      const { Map3DElement } = await google.maps.importLibrary("maps3d");
      if (!valid) return;
      const g = new Map3DElement({
        mode: "SATELLITE",
        center: { lat: v[0], lng: v[1], altitude: 0 },
        range: 3500,
        tilt: 55,
      });
      g.style.cssText = "display:block;width:100%;height:100%";
      $("map").hidden = true;
      let frame = document.createElement("div");
      frame.id = "map3";
      frame.append(g);
      $("map").after(frame);
      $("landbar").hidden = $("googleform").hidden = $("sets").hidden = true;
      $("mapmsg").textContent = "Google 3D · 覆盖因区域而异";
    } catch {
      fail();
    }
  };
}
