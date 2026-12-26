import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MindARThree} from 'mindar-image-three';
const TARGET='https://cdn.jsdelivr.net/gh/hiukim/mind-ar-js@1.2.5/examples/image-tracking/assets/card-example/card.mind';
const MODEL='../v83/ancient-chinese-house-iphone-labels-v2.glb';
const $=id=>document.getElementById(id);
const start=$('start'), stop=$('stop'), intro=$('intro'), toolbar=$('toolbar'), status=$('status'), setup=$('setupStatus'), layer=$('labels'), svg=$('leaders'), detail=$('detail');
let ar=null, anchor=null, modelGroup=null, modelReady=false, running=false, startup=false, cameraRunning=false;
const specs=[
 {name:'屋顶',sub:'屋面 · 屋脊 · 檐口',desc:'坡屋顶、屋脊与檐口共同组织建筑顶部轮廓，并承担遮蔽和排水功能。',point:[0,.52,.42],dx:45,dy:-52,side:'right'},
 {name:'木构架',sub:'柱 · 梁 · 承重骨架',desc:'柱与梁组成木构承重骨架，构件之间的连接体现传统木作技艺。',point:[-.46,-.06,.61],dx:-85,dy:-12,side:'left'},
 {name:'围护墙体',sub:'空间围合 · 内外界面',desc:'墙体组织室内外空间界面，体现建筑的围合、分隔与防护功能。',point:[.63,-.23,.61],dx:85,dy:12,side:'right'},
 {name:'建筑入口',sub:'门 · 门槛 · 出入路径',desc:'门、门槛与台阶构成进入建筑的过渡空间，引导观众理解内外空间的关系。',point:[0,-.47,.69],dx:-45,dy:58,side:'left'}
];
const ns='http://www.w3.org/2000/svg';
const cards=specs.map((s,i)=>{
 const line=document.createElementNS(ns,'line'), dot=document.createElementNS(ns,'circle');dot.setAttribute('r','3');
 svg.append(line,dot);
 const box=document.createElement('button');box.type='button';box.className='tag';
 const title=document.createElement('strong'),sub=document.createElement('span');title.textContent=String(i+1).padStart(2,'0')+' '+s.name;sub.textContent=s.sub;box.append(title,sub);
 box.addEventListener('click',()=>{$('detailTitle').textContent=s.name;$('detailText').textContent=s.desc;detail.hidden=false;});
 layer.append(box);return {...s,box,line,dot,visible:false};
});
$('closeDetail').addEventListener('click',()=>detail.hidden=true);
function hideLabels(){layer.hidden=true;detail.hidden=true;}
function setStatus(str){if(status.textContent!==str)status.textContent=str;}
function setCardVisible(card,visible){card.box.hidden=!visible;card.line.style.display=visible?'':'none';card.dot.style.display=visible?'':'none';card.visible=visible;}
const v=new THREE.Vector3(), camspace=new THREE.Vector3();
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function projectLabels(){
 if(!running || !anchor?.group.visible || !modelReady){hideLabels();return;}
 layer.hidden=false;
 const w=layer.clientWidth,h=layer.clientHeight;
 if(w<1||h<1)return;
 const top=toolbar.getBoundingClientRect().bottom+10;
 const bottom=detail.hidden?h-16:detail.getBoundingClientRect().top-10;
 modelGroup.updateWorldMatrix(true,false);
 ar.camera.updateMatrixWorld();
 const visible=[];
 for(const card of cards){
  v.fromArray(card.point).applyMatrix4(modelGroup.matrixWorld);
  camspace.copy(v).applyMatrix4(ar.camera.matrixWorldInverse);
  v.project(ar.camera);
  if(camspace.z>=0 || !Number.isFinite(v.x)||!Number.isFinite(v.y)||v.z < -1||v.z>1||Math.abs(v.x)>1.12||Math.abs(v.y)>1.12){setCardVisible(card,false);continue;}
  setCardVisible(card,true);
  card.px=(v.x*.5+.5)*w;card.py=(-v.y*.5+.5)*h;
  const bw=card.box.offsetWidth||122,bh=card.box.offsetHeight||52;
  card.width=bw;card.height=bh;
  card.x=clamp(card.px+card.dx,bw/2+8,w-bw/2-8);
  card.y=clamp(card.py+card.dy,top+bh/2,bottom-bh/2);
  visible.push(card);
 }
 // Separate vertically colliding labels. Each label is screen-facing, never inherits model rotation.
 for(const side of ['left','right']){
  const group=visible.filter(c=>c.side===side).sort((a,b)=>a.y-b.y);
  for(let i=1;i<group.length;i++){
   const a=group[i-1],b=group[i];
   if(Math.abs(a.x-b.x)<(a.width+b.width)*.5+4){
    b.y=Math.max(b.y,a.y+(a.height+b.height)*.5+6);
   }
  }
  for(let i=group.length-1;i>=0;i--){
   const c=group[i];c.y=Math.min(c.y,bottom-c.height/2);
   if(i>0){const p=group[i-1];if(Math.abs(p.x-c.x)<(p.width+c.width)*.5+4)p.y=Math.min(p.y,c.y-(p.height+c.height)*.5-6);}
  }
 }
 for(const c of visible){
  c.y=clamp(c.y,top+c.height/2,bottom-c.height/2);
  c.box.style.left=c.x+'px';c.box.style.top=c.y+'px';
  const edgeX=clamp(c.px,c.x-c.width/2,c.x+c.width/2);
  const edgeY=clamp(c.py,c.y-c.height/2,c.y+c.height/2);
  c.line.setAttribute('x1',c.px);c.line.setAttribute('y1',c.py);c.line.setAttribute('x2',edgeX);c.line.setAttribute('y2',edgeY);
  c.dot.setAttribute('cx',c.px);c.dot.setAttribute('cy',c.py);
 }
}
function timed(p,ms){let timer;return Promise.race([p,new Promise((_,rej)=>timer=setTimeout(()=>rej(new Error('启动超时，请确认已允许 Safari 相机并检查网络。')),ms))]).finally(()=>clearTimeout(timer));}
async function init(){
 if(startup||running)return;startup=true;start.disabled=true;setup.textContent='准备识别数据、模型和相机…';
 try {
  if(!navigator.mediaDevices?.getUserMedia)throw new Error('当前浏览器没有摄像头权限接口，请用 iPhone Safari 打开 HTTPS 地址。');
  ar=new MindARThree({container:$('ar'),imageTargetSrc:TARGET,maxTrack:1,uiLoading:'no',uiScanning:'no',uiError:'no',warmupTolerance:5,missTolerance:8});
  ar.renderer.domElement.style.zIndex='1';ar.renderer.domElement.style.pointerEvents='none';
  if(ar.cssRenderer?.domElement){ar.cssRenderer.domElement.style.pointerEvents='none';ar.cssRenderer.domElement.style.zIndex='2';}
  ar.renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  ar.renderer.setClearColor(0x000000,0);
  const ambient=new THREE.HemisphereLight(0xfff8e8,0xb3a38b,2.25);ar.scene.add(ambient);
  const light=new THREE.DirectionalLight(0xffffff,2);light.position.set(1,2,3);ar.scene.add(light);
  anchor=ar.addAnchor(0);
  modelGroup=new THREE.Group();
  modelGroup.scale.setScalar(.42);modelGroup.position.set(0,0,.34);
  anchor.group.add(modelGroup);
  modelReady=false;
  const modelPromise=new GLTFLoader().loadAsync(MODEL).then(gltf=>{
   const remove=[];gltf.scene.traverse(o=>{if(/^annotation_/i.test(o.name))remove.push(o);});remove.forEach(o=>o.removeFromParent());
   modelGroup.add(gltf.scene);modelReady=true;
  });
  anchor.onTargetFound=()=>{setStatus('识别成功｜请缓慢左右移动手机，查看文字始终正向。');};
  anchor.onTargetLost=()=>{hideLabels();setStatus('识别图已移出画面，请重新对准识别图。');};
  intro.hidden=true;toolbar.hidden=false;
  setStatus('正在申请相机权限并初始化空间识别…');
  const cameraPromise=ar.start().then(()=>{cameraRunning=true;const video=$('ar').querySelector('video');if(video){video.style.zIndex='0';video.muted=true;video.playsInline=true;}});
  await timed(Promise.all([modelPromise,cameraPromise]),45000);
  running=true;
  setStatus(anchor.group.visible?'识别成功｜请缓慢左右移动手机。':'请将镜头对准电脑显示的识别图。');
  ar.renderer.setAnimationLoop(()=>{if(!running)return;ar.renderer.render(ar.scene,ar.camera);projectLabels();});
 }catch(err){
  console.error(err);
  cleanup();intro.hidden=false;toolbar.hidden=true;start.disabled=false;
  setup.textContent='无法启动 AR：'+(err?.message||'请确认相机权限、网络和 Safari 浏览器。');
 }finally{startup=false;}
}
function cleanup(){
 running=false;hideLabels();if(ar){
  try{ar.renderer.setAnimationLoop(null);}catch(e){}
  try{if(cameraRunning)ar.stop();else if(ar.video?.srcObject)ar.video.srcObject.getTracks().forEach(t=>t.stop());}catch(e){}
  try{ar.renderer.dispose();}catch(e){}
 }
 $('ar').replaceChildren();ar=null;anchor=null;modelGroup=null;cameraRunning=false;modelReady=false;
}
start.addEventListener('click',init);
stop.addEventListener('click',()=>{location.reload();});
window.addEventListener('pagehide',()=>{if(ar?.video?.srcObject)ar.video.srcObject.getTracks().forEach(t=>t.stop());});
start.disabled=false;start.textContent='启动 iPhone AR';setup.textContent='AR 组件已就绪，启动后请允许相机。';window.v84moduleReady=true;
