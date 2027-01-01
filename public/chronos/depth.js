// The all-sky image is an infinitely distant celestial sphere, not a distance map.
// Its longitude runs westwards from RA 12h. The texture's first row is north.
const fullscreen = `#version 300 es
void main(){
 vec2 p=vec2(float(gl_VertexID==1),float(gl_VertexID==2));
 gl_Position=vec4(p*4.-1.,0.,1.);
}`;
const milkyWay = `#version 300 es
precision highp float;
uniform sampler2D sky;
uniform mat3 basis;
uniform vec4 camera;
out vec4 outColor;
void main(){
 vec2 p=(gl_FragCoord.xy-camera.xy)/camera.z;
 vec3 ray=normalize(transpose(basis)*vec3(p,1.));
 vec2 uv=vec2(.5-atan(ray.y,ray.x)*.15915494309,.5-asin(clamp(ray.z,-1.,1.))*.31830988618);
 vec3 light=textureLod(sky,uv,camera.w).rgb;
 light=max(vec3(0),light-.019)*vec3(.53,.58,.72);
 outColor=vec4(light,max(light.r,max(light.g,light.b)));
}`;
const field = `#version 300 es
precision highp float;
layout(location=0) in vec4 source;
uniform mat3 basis;
uniform vec3 origin;
uniform vec4 screen;
uniform vec2 lens;
uniform float exposure;
out vec3 flux;
void main(){
 float a=source.x*0.00009587526;
 float b=source.y*0.00004793763-1.570796327;
 float distanceLy=exp2(source.z/4095.)-1.;
 vec3 world=distanceLy*vec3(cos(a)*cos(b),sin(a)*cos(b),sin(b));
 vec3 p=basis*(world-origin);
 if(p.z<=0.00001){gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;return;}
 float mag=mod(source.w,256.)*.125-12.+1.50515*log2(length(p)/32.6156);
 float tone=clamp((floor(source.w/256.)-80.)/120.,0.,1.);
 vec3 tint=mix(vec3(.64,.77,1.),vec3(1.,.73,.49),tone);
 float brightness=clamp(exp2((8.-mag)*.63),.035,12.);
 flux=exposure*tint*min(.91,.36*brightness);
 vec2 xy=screen.zw+lens.x*p.xy/p.z*vec2(1.,-1.);
 gl_Position=vec4((xy/screen.xy*2.-1.)*vec2(1.,-1.),0.,1.);
 gl_PointSize=lens.y*clamp(2.8*sqrt(brightness),1.65,10.);
}`;
const photon = `#version 300 es
precision highp float;
in vec3 flux;
out vec4 outColor;
void main(){
 vec2 p=gl_PointCoord*2.-1.;
 float d=dot(p,p);
 vec3 s=flux*(exp(-6.*d)+.08*exp(-2.5*d));
 outColor=vec4(s,max(s.x,max(s.y,s.z)));
}`;

export function sectors(axis, angle, travel) {
  const visible = [];
  for (let id = 0; id < 32; id++) {
    const ra = (((id % 8) + 0.5) * Math.PI) / 4,
      dec = ((Math.floor(id / 8) - 1.5) * Math.PI) / 4;
    const dot =
      Math.cos(dec) * (axis[0] * Math.cos(ra) + axis[1] * Math.sin(ra)) + axis[2] * Math.sin(dec);
    if (dot > Math.cos(Math.min(Math.PI, angle + 0.57 + Math.atan(travel / 130))))
      visible.push({ id, dot });
  }
  return visible.sort((a, b) => b.dot - a.dot).map((x) => x.id);
}

export function depth(gl, invalidate) {
  const tiles = new Map(),
    requested = new Set(),
    image = new Image();
  let galaxy,
    stars,
    tex,
    empty,
    queue = [32],
    inflight = 0,
    loaded = false;
  function shader(v, f, keys) {
    const program = gl.createProgram();
    for (const [kind, source] of [
      [gl.VERTEX_SHADER, v],
      [gl.FRAGMENT_SHADER, f],
    ]) {
      const part = gl.createShader(kind);
      gl.shaderSource(part, source);
      gl.compileShader(part);
      if (!gl.getShaderParameter(part, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(part));
      gl.attachShader(program, part);
      gl.deleteShader(part);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(program));
    return {
      program,
      ...Object.fromEntries(keys.map((k) => [k, gl.getUniformLocation(program, k)])),
    };
  }
  function texture() {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  function upload(tile) {
    tile.vao = gl.createVertexArray();
    gl.bindVertexArray(tile.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, tile.data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.UNSIGNED_SHORT, false, 8, 0);
    gl.bindVertexArray(null);
  }
  function restore() {
    galaxy = shader(fullscreen, milkyWay, ["camera", "basis"]);
    stars = shader(field, photon, ["origin", "basis", "screen", "lens", "exposure"]);
    empty = gl.createVertexArray();
    tex = gl.createTexture();
    if (loaded) texture();
    for (const t of tiles.values()) upload(t);
  }
  restore();
  image.onload = () => {
    loaded = true;
    if (!gl.isContextLost()) texture();
    invalidate();
  };
  image.src = "./data/galaxy.webp";
  async function next() {
    if (inflight >= 2) return;
    const id = queue.find((i) => !requested.has(i));
    if (id === undefined) return;
    requested.add(id);
    inflight++;
    try {
      const res = await fetch("./data/halo/" + String(id).padStart(2, "0") + ".bin");
      if (!res.ok) throw Error("Star tile " + id);
      const data = await res.arrayBuffer();
      if (!data.byteLength || data.byteLength % 8) throw Error("Invalid star tile");
      const tile = { data, start: performance.now() };
      tiles.set(id, tile);
      if (!gl.isContextLost()) upload(tile);
      invalidate();
    } catch (e) {
      console.warn(e);
    } finally {
      inflight--;
      next();
    }
  }
  return {
    restore,
    draw({ basis, w, h, cx, cy, focal, dpr, eye, epoch }) {
      gl.bindVertexArray(empty);
      if (loaded) {
        gl.useProgram(galaxy.program);
        gl.uniformMatrix3fv(galaxy.basis, false, basis);
        gl.uniform4f(
          galaxy.camera,
          cx * dpr,
          (h - cy) * dpr,
          focal * dpr,
          Math.max(0, Math.log2(image.width / (6.28 * focal * dpr))),
        );
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      if (!epoch) {
        const half = Math.atan(Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy)) / focal);
        queue = [32, ...sectors([basis[2], basis[5], basis[8]], half, Math.hypot(...eye))];
        next();
        if (tiles.has(32)) next();
        gl.useProgram(stars.program);
        gl.uniformMatrix3fv(stars.basis, false, basis);
        gl.uniform3fv(stars.origin, eye);
        gl.uniform4f(stars.screen, w, h, cx, cy);
        gl.uniform2f(stars.lens, focal, dpr);
        const now = performance.now();
        for (const id of queue) {
          const tile = tiles.get(id);
          if (!tile) continue;
          const exposure = Math.min(1, (now - tile.start) / 900);
          if (exposure < 1) invalidate();
          gl.uniform1f(stars.exposure, exposure);
          gl.bindVertexArray(tile.vao);
          gl.drawArrays(gl.POINTS, 0, tile.data.byteLength / 8);
        }
      }
      gl.bindVertexArray(null);
    },
  };
}
