import { depth } from "./depth.js";
// Single GPU point pass. Positions are in HYG equatorial light-years.
// 2D overlay and GPU share the same off-axis perspective and CSS pixel units.
const vertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 tint;
layout(location=2) in float absoluteMag;
uniform vec3 origin;
uniform mat3 basis;
uniform vec4 screen;
uniform vec3 lens;
uniform int highlight;
uniform bool earth;
uniform bool inspect;
out vec3 hue;
out float strength;
out float size;
void main(){
  vec3 p=basis*(position-origin);
  float d=length(p);
  if(p.z<=.00001 || (gl_VertexID==0 && earth) || (inspect && d<.011)){
    gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=1.;return;
  }
  vec2 xy=screen.zw+lens.x*p.xy/p.z*vec2(1.,-1.);
  gl_Position=vec4((xy/screen.xy*2.-1.)*vec2(1.,-1.),0.,1.);
  float mag=absoluteMag+5.*log2(max(.00001,d)/32.6156)*.30103;
  float light=exp2(-.45*(mag-2.));
  float r=clamp(12.*sqrt(light),1.45,47.);
  if(gl_VertexID==highlight) r=max(r,19.);
  size=min(lens.z,2.*r*lens.y);
  gl_PointSize=size;
  hue=tint;
  strength=clamp(.06+1.8*light,.075,1.25);
}`;
const fragment = `#version 300 es
precision highp float;
in vec3 hue;
in float strength;
in float size;
out vec4 outColor;
void main(){
  vec2 p=gl_PointCoord*2.-1.;
  float d=length(p);
  if(d>1.) discard;
  float core=exp(-d*d*min(135.,.45*size*size));
  float halo=exp(-6.7*d)*.36;
  float rays=exp(-min(abs(p.x),abs(p.y))*65.-d*5.)*.12*smoothstep(24.,65.,size);
  vec3 rgb=mix(hue,vec3(1.),.45)*core+hue*(halo+rays+.055*exp(-3.5*d)*smoothstep(32.,80.,size));
  rgb*=strength*(1.-smoothstep(.8,1.,d)); outColor=vec4(rgb,max(rgb.r,max(rgb.g,rgb.b)));
}`;

export function skyLayer(overlay, invalidate) {
  const layer = document.createElement("canvas");
  layer.style.pointerEvents = "none";
  layer.setAttribute("aria-hidden", "true");
  const gl = layer.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    powerPreference: "low-power",
  });
  if (!gl) return null;
  let deep;
  let program,
    buffer,
    uniform,
    limit,
    rows,
    count = 0;
  function upload() {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, rows, gl.STATIC_DRAW);
    for (const [i, n, offset] of [
      [0, 3, 0],
      [1, 3, 12],
      [2, 1, 24],
    ]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, 28, offset);
    }
  }
  function init() {
    program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    limit = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1];
    uniform = Object.fromEntries(
      ["basis", "screen", "lens", "origin", "highlight", "earth", "inspect"].map((k) => [
        k,
        gl.getUniformLocation(program, k),
      ]),
    );
    buffer = gl.createBuffer();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.clearColor(0, 0, 0, 0);
    if (rows) upload();
  }
  try {
    init();
    deep = depth(gl, invalidate);
  } catch (error) {
    console.warn(error);
    return null;
  }
  overlay.before(layer);
  layer.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    layer.hidden = true;
    invalidate();
  });
  layer.addEventListener("webglcontextrestored", () => {
    init();
    deep.restore();
    layer.hidden = false;
    invalidate();
  });
  return {
    positions(stars) {
      if (!rows || gl.isContextLost()) return;
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        rows[7 * i] = s[3];
        rows[7 * i + 1] = s[4];
        rows[7 * i + 2] = s[5];
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, rows);
    },
    catalogue(stars, palette, color) {
      const colors = palette.map((c) =>
        c
          .slice(1)
          .match(/../g)
          .map((x) => parseInt(x, 16) / 255),
      );
      count = stars.length;
      rows = new Float32Array(7 * count);
      stars.forEach((s, i) => {
        s.gpuIndex = i;
        rows.set([s[3], s[4], s[5], ...colors[color(s)], s[6]], i * 7);
      });
      if (!gl.isContextLost()) upload();
    },
    draw({ w, h, cx, cy, dpr, focal, sy, cyaw, sp, cp, eye, highlight, earth, inspect, epoch }) {
      if (!count || layer.hidden || gl.isContextLost()) return false;
      if (layer.width !== overlay.width || layer.height !== overlay.height) {
        layer.width = overlay.width;
        layer.height = overlay.height;
        gl.viewport(0, 0, layer.width, layer.height);
        layer.style.background =
          "radial-gradient(circle at " + cx + "px " + cy + "px,#0c192c,#02050e 78%)";
      }
      gl.clear(gl.COLOR_BUFFER_BIT);
      const basis = [cyaw, -sy * sp, sy * cp, -sy, -cyaw * sp, cyaw * cp, 0, cp, sp];
      deep.draw({ basis, w, h, cx, cy, focal, dpr, eye, epoch });
      gl.useProgram(program);
      gl.uniformMatrix3fv(uniform.basis, false, basis);
      gl.uniform3fv(uniform.origin, eye);
      gl.uniform4f(uniform.screen, w, h, cx, cy);
      gl.uniform3f(uniform.lens, focal, dpr, limit);
      gl.uniform1i(uniform.highlight, highlight);
      gl.uniform1i(uniform.earth, earth);
      gl.uniform1i(uniform.inspect, inspect);
      gl.drawArrays(gl.POINTS, 0, count);
      return true;
    },
  };
}
