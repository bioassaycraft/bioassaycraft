const $=id=>document.getElementById(id),cv=$('c'),g=cv.getContext('2d'),A=Astronomy,rot=A.Rotation_EQJ_ECL(),tau=Math.PI*2,day=86400000, names='水星 金星 地球 火星 木星 土星 天王星 海王星 月球'.split(' '),bodies='Mercury Venus Earth Mars Jupiter Saturn Uranus Neptune Moon'.split(' '),a=[.387,.723,1,1.524,5.203,9.54,19.19,30.07],colors=['#baafa2','#ffc97e','#61bfff','#ef8862','#ecc59b','#e8d4a6','#83dfda','#688dff','#d9dde5'],bg=document.createElement('canvas'),h=bg.getContext('2d')
names.forEach(n=>$('focusBody').add(new Option(n)))
let w,H,dpr,t=Date.now(),origin=t,last=0,yaw=-.5,tilt=.84,z=1,follow=-1,run=true,dir=1,metric=false,style=0,pts=[],paths=[],weave=[],cache=-1,cam=[0,0,0],prev='',pinch=0
function resize(){
 w=innerWidth;H=innerHeight;dpr=Math.min(devicePixelRatio,2);cv.width=w*dpr;cv.height=H*dpr;g.setTransform(dpr,0,0,dpr,0,0);bg.width=cv.width;bg.height=cv.height;h.scale(dpr,dpr)
 let seed=86,R=()=>((seed=seed*16807%2147483647)/2147483647)
 h.fillStyle='#040812';h.fillRect(0,0,w,H)
 for(let i=0;i<160;i++){let x=w*R(),y=H*(.92-.86*x/w+(R()-.5)*.42),r=w*(.04+.24*R()),l=h.createRadialGradient(x,y,0,x,y,r);l.addColorStop(0,i%3?'#31598912':'#6f506e13');l.addColorStop(1,'#07142500');h.fillStyle=l;h.fillRect(x-r,y-r,2*r,2*r)}
 for(let i=0;i<w*H/160;i++){let x=w*R(),y=i%2?H*R():H*(.9-.8*x/w+(R()+R()+R()-1.5)*.27),r=.18+R()**8*1.02;h.fillStyle=R()<.24?'#ffe1ba':'#d3e6ff';h.globalAlpha=.1+.76*R();h.beginPath();h.arc(x,y,r,0,tau);h.fill();if(r>1.17){h.globalAlpha=.28;h.fillRect(x-4,y-.25,8,.5);h.fillRect(x-.25,y-4,.5,8)}}
}
onresize=resize;resize()
function vec(i,time){let v=A.RotateVector(rot,i===8?A.GeoMoon(new Date(time)):A.HelioVector(bodies[i],new Date(time)));return [v.x,v.y,v.z]}
function map(v,i){let k=i===8?.058/Math.hypot(...v):metric?1/31:[.151,.243,.343,.443,.581,.716,.858,1][i]/a[i];return v.map(x=>x*k)}
function orbit(){paths=a.map((x,i)=>Array.from({length:181},(_,j)=>map(vec(i,t+day*365.256*x**1.5*j/180),i)))}
orbit()
function proj(v){let [x,y,b]=v.map((q,i)=>q-cam[i]),u=x*Math.cos(yaw)-y*Math.sin(yaw),r=y*Math.cos(yaw)+x*Math.sin(yaw),s=Math.min(w*.448,(H-(w<701?235:155))*.57/Math.max(.57,Math.sin(tilt)))*z;return [w/2+s*u,H*.48-s*(r*Math.sin(tilt)+b*Math.cos(tilt))]}
function orb(x,y,r,col,sun=false){
 let l=g.createRadialGradient(x-r*.38,y-r*.38,0,x,y,r);l.addColorStop(0,sun?'#ffffef':'#fff2de');l.addColorStop(.45,col);l.addColorStop(1,sun?'#fc9c41':'#060b19');g.fillStyle=l;g.beginPath();g.arc(x,y,r,0,tau);g.fill()
}
function frame(ms){
 let dt=Math.min(.06,(ms-last)/1000);last=ms;if(run)t+=dt*day*dir*Number($('speed').value)
 if(t<Date.UTC(1800,0)||t>=Date.UTC(2201,0)){t=Math.max(Date.UTC(1800,0),Math.min(t,Date.UTC(2201,0)-1));play(false)}
 let iso=new Date(t).toISOString(),txt=iso.slice(0,10)+'　'+iso.slice(11,19)
 if(txt!==prev){$('stamp').textContent=txt;$('date').value=iso.slice(0,10);prev=txt;$('line').value=(t-origin)/day}
 g.drawImage(bg,0,0,w,H);if(style===1){g.fillStyle='#28170797';g.fillRect(0,0,w,H)}
 let V=bodies.map((_,i)=>map(vec(i,t),i));V[8]=V[8].map((q,i)=>q+V[2][i]);cam=cam.map((q,i)=>q+((follow<0?0:V[follow][i])-q)*.13)
 let sun=proj([0,0,0]);pts=V.map(proj)
 g.lineWidth=.85;g.strokeStyle=style===1?'#e6bb757b':'#accbea58'
 paths.forEach((path,i)=>{g.beginPath();path.forEach(v=>g.lineTo(...proj(v)));g.closePath();g.stroke()})
 if(style===2){
 let key=Math.floor(t/day/12);if(key!==cache){cache=key;weave=Array.from({length:365},(_,j)=>[1,2].map(i=>map(vec(i,(key*12-j*8)*day),i)))}
 g.strokeStyle='#f1cb8f2a';g.lineWidth=.6;g.beginPath();for(let [a,b] of weave){g.moveTo(...proj(a));g.lineTo(...proj(b))}g.stroke();g.beginPath();for(let [a,b] of weave)g.lineTo(...proj(a.map((v,i)=>(v+b[i])*0.5)));g.strokeStyle='#fdd897dc';g.lineWidth=1.5;g.stroke()}
 let [x,y]=sun,r=Math.min(27,Math.min(w,H)*.024)*Math.min(1.5,z**.25)
 let glow=g.createRadialGradient(x,y,0,x,y,8*r);['#fff4b8','#ffae42a8','#ff862844','#ff842511','#ff842500'].forEach((c,i)=>glow.addColorStop([0,.12,.23,.57,1][i],c));g.fillStyle=glow;g.fillRect(x-8*r,y-8*r,16*r,16*r);orb(x,y,r,'#fff5ae',true)
 let labels=[]
 pts.forEach(([x,y],i)=>{
 let r=[4,6,7,5,15,12,9,9,2.6][i]*(w<700?.72:1)*Math.min(1.65,z**.3)
 if(i===5){g.beginPath();g.ellipse(x,y,r*1.85,r*.46,-.36,0,tau);g.lineWidth=r*.24;g.strokeStyle='#ecd19ac7';g.stroke()}
 orb(x,y,r,style===1?'#ecbc72':colors[i])
 if(i===4){g.save();g.beginPath();g.arc(x,y,r,0,tau);g.clip();g.fillStyle='#85492866';for(let k of [-.6,-.22,.19,.52])g.fillRect(x-r,y+k*r,2*r,r*.14);g.restore()}
 if((i!==8||z>2||follow===8)&&!document.body.classList.contains('silent')&&(!metric||z>5||i>3||follow===i)){
 g.font='12px system-ui';g.textAlign='center';g.fillStyle=follow===i?'#ffdb96':'#dee4ed';let yy=y+r+18
 for(let q of labels)if(Math.abs(x-q[0])<42&&Math.abs(yy-q[1])<17)yy=y-r-10
 labels.push([x,yy]);g.fillText(names[i],x,yy)}
 })
 requestAnimationFrame(frame)
}
function play(v){run=v;$('pause').textContent=v?'Ⅱ':'▶';$('rate').textContent='UTC　·　'+(v?(dir<0?'反向 ':'')+$('speed').selectedOptions[0].text:'已暂停')}
function focusOn(i){follow=i;$('focusBody').selectedIndex=i+1;z=i<0?1:metric?12:2.5;$('hint').textContent=i<0?'拖动旋转 · 点选行星 · 双击复位':'跟随　'+names[i]+'　/　双击复位'}
$('focusBody').onchange=e=>focusOn(e.target.selectedIndex-1)
$('pause').onclick=()=>play(!run);$('back').onclick=()=>{dir*=-1;play(true)}
$('speed').onchange=()=>play(true)
$('line').oninput=e=>{play(false);t=origin+day*Number(e.target.value)}
$('line').onchange=()=>{origin=t;$('line').value=0;orbit()}
$('date').onchange=e=>{if(Number.isFinite(e.target.valueAsNumber)&&e.target.validity.valid){origin=t=e.target.valueAsNumber;orbit();play(false)}}
$('now').onclick=()=>{t=origin=Date.now();dir=1;$('speed').selectedIndex=0;play(true);orbit()}
$('scale').onclick=e=>{metric=!metric;e.target.textContent=metric?'等距':'压缩';cache=-1;orbit();focusOn(-1)}
$('mode').onclick=e=>{style=(style+1)%3;e.target.textContent=['星夜','黄铜','织光'][style];if(style===2){metric=false;$('scale').textContent='压缩';cache=-1;orbit();focusOn(-1);z=2.35;tilt=1.55}else z=1}
$('quiet').onclick=()=>document.body.classList.add('silent')
$('info').onclick=()=>$('help').showModal()
$('save').onclick=()=>{let link=document.createElement('a');link.download='Chronos-'+new Date(t).toISOString().slice(0,10)+'.png';link.href=cv.toDataURL();link.click()}
function zoom(k){z=Math.max(.38,Math.min(96,z*k))}
$('plus').onclick=()=>zoom(1.35);$('minus').onclick=()=>zoom(.74)
cv.onwheel=e=>{e.preventDefault();zoom(Math.exp(-e.deltaY*.001))};cv.ondblclick=()=>focusOn(-1)
let fingers=new Map(),moved=0
function gap(){let [a,b]=fingers.values();return Math.hypot(a.x-b.x,a.y-b.y)}
cv.onpointerdown=e=>{cv.setPointerCapture(e.pointerId);fingers.set(e.pointerId,e);moved=0;if(fingers.size===2)pinch=gap()}
cv.onpointermove=e=>{let p=fingers.get(e.pointerId);if(!p)return;fingers.set(e.pointerId,e);if(fingers.size===2){let q=gap();zoom(q/Math.max(1,pinch));pinch=q;moved=50;return}
 let dx=e.x-p.x,dy=e.y-p.y;moved+=Math.abs(dx)+Math.abs(dy);yaw+=dx*.006;tilt=Math.max(.12,Math.min(1.57,tilt+dy*.005))}
cv.onpointercancel=e=>fingers.delete(e.pointerId)
cv.onpointerup=e=>{fingers.delete(e.pointerId);if(moved>7)return;if(document.body.classList.contains('silent')){document.body.classList.remove('silent');return}let ds=pts.map(([x,y])=>Math.hypot(x-e.x,y-e.y)),k=Math.min(...ds);if(k<22)focusOn(ds.indexOf(k))}
onkeydown=e=>{if(e.key==='Escape')document.body.classList.remove('silent')}
play(true);requestAnimationFrame(frame)
