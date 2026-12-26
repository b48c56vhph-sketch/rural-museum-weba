import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
window.THREE=THREE;
const $=id=>document.getElementById(id);
const start=$('start'),intro=$('intro'),setup=$('setup'),hud=$('hud'),status=$('status'),lock=$('lock'),reticle=$('reticle'),anchorInfo=$('anchorInfo'),layer=$('labels'),svg=$('lines'),detail=$('detail'),canvas=$('camera');
const modelUrl='../v83/ancient-chinese-house-iphone-labels-v2.glb';
let xr=null,scene,camera,root,body,building,ring,modelWidth=0,tracking='LIMITED',stableFrames=0,candidate=null,locked=false,labels=false,ready=false,running=false,failed=false;
let positionSnapshot=null,loadError=false,offset=new THREE.Vector3();
const ray=new THREE.Raycaster(),plane=new THREE.Plane(new THREE.Vector3(0,1,0),0),point=new THREE.Vector3(),camPoint=new THREE.Vector3(),v=new THREE.Vector3();
const ns='http://www.w3.org/2000/svg';
const specs=[
 ['屋顶','屋面 · 屋脊 · 檐口',[0,.52,.42],40,-48,'坡屋顶、屋脊与屋檐组织建筑顶部轮廓，并承担遮蔽与排水功能。'],
 ['木构架','柱 · 梁 · 承重骨架',[-.46,-.06,.61],-82,-15,'柱梁形成传统木构建筑的承重骨架，构件连接体现地方营造技艺。'],
 ['围护墙体','空间围合 · 内外界面',[.63,-.23,.61],82,12,'围护墙体形成建筑空间内外的界面，承担围合、分隔与防护功能。'],
 ['建筑入口','门 · 门槛 · 出入路径',[0,-.47,.69],-48,52,'门、门槛和台阶组织出入路径，形成室内外空间的过渡。']
].map((a,i)=>{
 const [name,sub,p,dx,dy,txt]=a,line=document.createElementNS(ns,'line'),dot=document.createElementNS(ns,'circle');
 dot.setAttribute('r','3');svg.append(line,dot);const btn=document.createElement('button');btn.className='tag';btn.type='button';btn.textContent=String(i+1).padStart(2,'0')+' '+name;
 const small=document.createElement('small');small.textContent=sub;btn.append(small);
 btn.onclick=()=>{$('detailTitle').textContent=name;$('detailBody').textContent=txt;detail.hidden=false;};
 layer.append(btn);return {point:new THREE.Vector3(...p),dx,dy,btn,line,dot};
});
$('dismiss').onclick=()=>detail.hidden=true;
function say(t){if(status.textContent!==t)status.textContent=t;}
function hideLabels(){layer.hidden=true;detail.hidden=true;}
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function placeLabels(){
 if(!locked||!labels||tracking!=='NORMAL'||!building?.visible||!root?.visible){hideLabels();return;}
 layer.hidden=false;root.updateWorldMatrix(true,true);camera.updateMatrixWorld();const w=layer.clientWidth,h=layer.clientHeight;
 const top=$('top').getBoundingClientRect().bottom+8,bottom=Math.min($('bottom').getBoundingClientRect().top-8,detail.hidden?h:detail.getBoundingClientRect().top-8);
 for(const s of specs){
  v.copy(s.point).applyMatrix4(building.matrixWorld);camPoint.copy(v).applyMatrix4(camera.matrixWorldInverse);v.project(camera);
  const seen=camPoint.z<0&&v.z>=-1&&v.z<=1&&Math.abs(v.x)<1.08&&Math.abs(v.y)<1.08;
  s.btn.hidden=!seen;s.line.style.display=seen?'':'none';s.dot.style.display=seen?'':'none';if(!seen)continue;
  let px=(v.x*.5+.5)*w,py=(-v.y*.5+.5)*h;
  let bw=s.btn.offsetWidth,bh=s.btn.offsetHeight;
  const x=clamp(px+s.dx,bw/2+6,w-bw/2-6),y=clamp(py+s.dy,top+bh/2,bottom-bh/2);
  s.btn.style.left=x+'px';s.btn.style.top=y+'px';
  s.line.setAttribute('x1',px);s.line.setAttribute('y1',py);s.line.setAttribute('x2',clamp(px,x-bw/2,x+bw/2));s.line.setAttribute('y2',clamp(py,y-bh/2,y+bh/2));s.dot.setAttribute('cx',px);s.dot.setAttribute('cy',py);
 }
}
function formatAnchor(){
 if(!positionSnapshot)return;
 anchorInfo.textContent='空间锚点已锁定 | X '+positionSnapshot.x.toFixed(2)+' / Y '+positionSnapshot.y.toFixed(2)+' / Z '+positionSnapshot.z.toFixed(2)+' | 目标宽度 '+$('size').value+' m（估计）';
}
function resizeModel(){
 if(!body||!modelWidth)return;
 body.scale.setScalar(Number($('size').value)/modelWidth);formatAnchor();
}
function setPlaceReady(yes){
 lock.disabled=!yes;lock.textContent=locked?'建筑位置已锁定':yes?'锁定建筑位置':'等待空间定位';
 reticle.classList.toggle('ready',yes);reticle.hidden=locked;
}
function setTracking(value){
 if(value!=='NORMAL'){stableFrames=0;tracking='LIMITED';return;}
 tracking='NORMAL';stableFrames=Math.min(stableFrames+1,60);
}
function updatePlacement({processCpuResult}){
 if(failed||!running||!camera||!root)return;
 const reality=processCpuResult?.reality;
 if(reality?.trackingStatus)setTracking(reality.trackingStatus);
 if(!ready){say(loadError?'建筑资源读取失败，请重新打开页面。':'正在加载古建筑模型…');return;}
 if(locked){
  // The anchor is never updated from the camera, image targets, hit-tests, or tracking recovery.
  // Only manual reset unlocks and allows re-placement.
  root.visible=tracking==='NORMAL';
  if(tracking==='NORMAL'){say('空间追踪正常｜建筑保持锁定，可绕行观察。');placeLabels();}
  else {say('空间追踪受限｜暂时隐藏建筑，保留原锚点；请缓慢移动手机恢复追踪。');hideLabels();}
  return;
 }
 root.visible=false;
 if(tracking!=='NORMAL'||stableFrames<12){candidate=null;ring.visible=false;setPlaceReady(false);say('正在扫描真实地面，请缓慢左右移动手机，保持画面有清晰纹理。');return;}
 camera.updateMatrixWorld();
 ray.setFromCamera(new THREE.Vector2(0,0),camera);
 // The SDK establishes the estimated ground at world Y=0. Do not use a fixed camera-relative offset.
 const intersection=ray.ray.intersectPlane(plane,point);
 if(!intersection||ray.ray.origin.y<=.03||ray.ray.direction.y>-.06||point.distanceTo(ray.ray.origin)>15){
  candidate=null;ring.visible=false;setPlaceReady(false);say('空间追踪正常｜请把镜头稍向下倾，准星对准真实地面。');return;
 }
 candidate=point.clone();
 ring.position.set(candidate.x,.005,candidate.z);ring.visible=true;setPlaceReady(true);
 say('空间追踪正常｜准星对准位置，点击锁定建筑。');
}
function initScene(){
 ({scene,camera}=xr.Threejs.xrScene());
 scene.add(new THREE.HemisphereLight(0xfff6e5,0x6c5f51,2.35));
 const sun=new THREE.DirectionalLight(0xffffff,2.1);sun.position.set(3,5,4);scene.add(sun);
 root=new THREE.Group();root.visible=false;scene.add(root);
 body=new THREE.Group();root.add(body);
 const ringGeo=new THREE.RingGeometry(.075,.095,48);ringGeo.rotateX(-Math.PI/2);
 ring=new THREE.Mesh(ringGeo,new THREE.MeshBasicMaterial({color:0x87ffa1,side:THREE.DoubleSide}));ring.visible=false;scene.add(ring);
 // In absolute scale mode initial x/z and yaw set the session reference; the engine estimates real camera height.
 camera.position.set(0,1.6,0);
 xr.XrController.updateCameraProjectionMatrix({origin:camera.position,facing:camera.quaternion});
 new GLTFLoader().loadAsync(modelUrl).then(gltf=>{
  building=gltf.scene;
  const remove=[];building.traverse(o=>{if(/^annotation_/i.test(o.name))remove.push(o);});remove.forEach(o=>o.removeFromParent());
  building.updateMatrixWorld(true);const box=new THREE.Box3().setFromObject(building),center=box.getCenter(new THREE.Vector3());
  modelWidth=box.max.x-box.min.x;
  if(!Number.isFinite(modelWidth)||modelWidth<=0)throw Error('模型尺寸无效');
  offset.set(-center.x,-box.min.y,-center.z);building.position.add(offset);
  body.add(building);ready=true;resizeModel();
 }).catch(e=>{loadError=true;console.error(e);say('建筑模型加载失败，请刷新页面。');});
 running=true;say('正在建立空间坐标，请慢慢扫描地面。');
}
function fail(error){
 failed=true;lock.disabled=true;console.error(error);
 let msg=error?.message||String(error||'无法启动');
 say('AR 启动失败：'+msg+'。请确认 Safari 摄像头及运动权限。');
 setup.textContent='启动失败：'+msg+'。请确认相机与运动权限，刷新重试。';
 setTimeout(()=>{try{xr?.stop()}catch{};hud.hidden=true;intro.hidden=false;start.disabled=true;start.textContent='请刷新后重试';},1200);
}
function startAR(){
 if(running||failed)return;
 try{
  xr=window.XR8;
  if(!xr?.XrController)throw Error('空间追踪引擎未加载完成');
  intro.hidden=true;hud.hidden=false;start.disabled=true;
  xr.XrController.configure({disableWorldTracking:false,scale:'absolute',enableLighting:false,enableWorldPoints:false});
  xr.addCameraPipelineModules([
   xr.GlTextureRenderer.pipelineModule(),xr.Threejs.pipelineModule(),xr.XrController.pipelineModule(),
   {name:'rural-museum-space-lock',
    onStart:()=>initScene(),
    onUpdate:updatePlacement,
    onCameraStatusChange:({status:s})=>{if(s==='failed')fail(new Error('相机访问失败'));else if(s==='requesting')say('请允许摄像头和动作传感器权限。');},
    onException:fail,
    listeners:[{event:'reality.trackingstatus',process:({detail:d})=>{if(d?.status)setTracking(d.status);}}]
   }
  ]);
  xr.run({canvas,allowedDevices:xr.XrConfig.device().MOBILE,cameraConfig:{direction:xr.XrConfig.camera().BACK}});
 }catch(e){fail(e);}
}
lock.onclick=()=>{
 if(locked||!candidate||tracking!=='NORMAL'||stableFrames<12||!ready)return;
 positionSnapshot=candidate.clone();root.position.copy(positionSnapshot);root.rotation.set(0,Math.atan2(camera.position.x-root.position.x,camera.position.z-root.position.z),0);
 locked=true;root.visible=true;ring.visible=false;reticle.hidden=true;$('adjust').hidden=false;setPlaceReady(false);formatAnchor();say('已锁定同一真实空间坐标，缓慢绕行观察。');
};
$('size').onchange=resizeModel;
$('rotateLeft').onclick=()=>{if(locked)root.rotation.y-=Math.PI/12;};
$('rotateRight').onclick=()=>{if(locked)root.rotation.y+=Math.PI/12;};
$('toggleLabels').onclick=()=>{labels=!labels;$('toggleLabels').textContent=labels?'隐藏标牌':'显示标牌';if(!labels)hideLabels();};
$('reset').onclick=()=>{locked=false;positionSnapshot=null;candidate=null;root.visible=false;labels=false;$('toggleLabels').textContent='显示标牌';$('adjust').hidden=true;reticle.hidden=false;anchorInfo.textContent='未锁定 | 保留当前 SLAM 会话';hideLabels();setPlaceReady(false);};
$('close').onclick=()=>{try{xr?.stop()}catch{};location.reload();};
window.addEventListener('pagehide',()=>{try{xr?.stop()}catch{}});
start.onclick=startAR;
let enginePrepared=false;
function sdkReady(){
 if(enginePrepared||!window.XR8?.XrController||!window.XR8?.Threejs)return;
 enginePrepared=true;
 start.disabled=false;start.textContent='启动无标记空间 AR';setup.textContent='引擎已就绪。请用 iPhone Safari 启动并允许相机与运动权限。';
}
window.addEventListener('xrloaded',sdkReady);
sdkReady();
setTimeout(()=>{if(!enginePrepared)setup.textContent='空间追踪引擎未就绪，请检查网络并刷新。';},35000);
