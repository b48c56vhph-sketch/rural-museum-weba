"""Generate a layered sectional demonstration from V8.3.1, preserving source surface.
This is NOT a surveyed structural model: cuts reveal no authenticated internal members.
Usage: python build.py source.glb output_dir (requires numpy and usd-core)
"""
import sys, struct, json, pathlib, math
import numpy as np
from pxr import Usd, UsdGeom, UsdShade, Sdf, Gf, Vt, UsdUtils
src=pathlib.Path(sys.argv[1]); out=pathlib.Path(sys.argv[2]).resolve(); out.mkdir(exist_ok=True,parents=True)
data=src.read_bytes(); jl=struct.unpack_from('<I',data,12)[0]; j=json.loads(data[20:20+jl]); buf=data[28+jl:]
def view(i):
 v=j['bufferViews'][i]; return buf[v.get('byteOffset',0):v.get('byteOffset',0)+v['byteLength']]
def acc(i,dtype,dim):
 a=j['accessors'][i]; return np.frombuffer(view(a['bufferView']),dtype,count=a['count']*dim,offset=a.get('byteOffset',0)).reshape(-1,dim)
p=acc(0,'<f4',3); n=acc(1,'<f4',3); uv=acc(2,'<f4',2); tri=acc(3,'<u4',1).reshape(-1,3)
floor=float(p[:,1].min()); verts=np.concatenate([p,n,uv],axis=1).astype(float); verts[:,1]-=floor
# Slice along the boundaries measured on the existing mesh cross sections.
# Polygon clipping retains every original surface triangle; the model has no
# documented inner joinery. Eight visible column zones and six wall/door zones
# are interpreted from the geometry, not claimed as a surveyed timber frame.
cuts=[-0.44-floor,-0.05-floor]
def clip(poly,axis,h,keep_above):
 res=[]
 for a,b in zip(poly,poly[1:]+poly[:1]):
  ina=(a[axis]>=h) if keep_above else (a[axis]<=h)
  inb=(b[axis]>=h) if keep_above else (b[axis]<=h)
  if ina:res.append(a)
  if ina!=inb:
   v=a+(b-a)*((h-a[axis])/(b[axis]-a[axis]));v[axis]=h;res.append(v)
 return res
columns=[(-.64,-.515),(-.27,-.187),(.187,.27),(.515,.64)]
xcuts=[v for box in columns for v in box]
zcuts=[-.29, .205]
names=['Platform','Roof_and_eaves']+[f'Column_{side}_{i+1}' for side in ['front','rear'] for i in range(4)]+['Front_left','Front_door','Front_right','Rear_enclosure','Left_enclosure','Right_enclosure']
parts={name:([],[],{}) for name in names}
def add(name,poly):
 if len(poly)<3:return
 vs,fs,idx=parts[name]
 for k in range(1,len(poly)-1):
  t=[poly[0],poly[k],poly[k+1]]
  if np.linalg.norm(np.cross(t[1][:3]-t[0][:3],t[2][:3]-t[0][:3]))<1e-12:continue
  f=[]
  for v in t:
   key=tuple(np.round(v,7))
   if key not in idx:idx[key]=len(vs);vs.append(v)
   f.append(idx[key])
  fs.append(f)
def divide(poly,axis,edges):
 result=[poly]
 for h in edges:
  out=[]
  for q in result:
   vs=[a[axis] for a in q]
   if min(vs)<h<max(vs):out.extend([clip(q,axis,h,False),clip(q,axis,h,True)])
   else:out.append(q)
  result=[q for q in out if len(q)>=3]
 return result
def classify(poly):
 x,y,z=np.mean(np.array(poly)[:,:3],axis=0)
 if z>=.205 or z<=-.29 or abs(x)<.515:
  side='front' if z>=0 else 'rear'
  for i,(lo,hi) in enumerate(columns):
   if lo<=x<=hi:return f'Column_{side}_{i+1}'
  if side=='rear':return 'Rear_enclosure'
  return 'Front_left' if x<-.187 else 'Front_right' if x>.187 else 'Front_door'
 return 'Left_enclosure' if x<0 else 'Right_enclosure'
for face in tri:
 poly=[verts[k] for k in face]
 if min(v[1] for v in poly)<cuts[0]:add('Platform',clip(poly,1,cuts[0],False))
 if max(v[1] for v in poly)>cuts[1]:add('Roof_and_eaves',clip(poly,1,cuts[1],True))
 q=clip(poly,1,cuts[0],True)
 if q:q=clip(q,1,cuts[1],False)
 if len(q)<3:continue
 for q in divide(q,2,zcuts):
  for r in divide(q,0,xcuts):add(classify(r),r)
groups=[]
for name in names:
 vs,fs,_=parts[name];assert vs and fs,name
 vv=np.array(vs,dtype=np.float32);vv[:,3:6]/=np.maximum(np.linalg.norm(vv[:,3:6],axis=1,keepdims=True),1e-8)
 groups.append((vv,np.array(fs,dtype=np.uint32)))
 print(name,len(vv),len(fs),np.round(vv[:,:3].min(0),3),np.round(vv[:,:3].max(0),3))
def area(v,f):
 a,b,c=v[f,0:3].transpose(1,0,2);return np.linalg.norm(np.cross(b-a,c-a),axis=1).sum()/2
orig=area(verts,tri);new=sum(area(v,f) for v,f in groups);print('Surface area preservation:',new/orig);assert abs(new/orig-1)<1e-5
# Platform stays at origin. Roof rises; enclosures slide out; visible post
# surfaces lift; after a hold, reverse in structural assembly order.
times=np.array([0,1,4.5,7.5,10,13,16,19,22,23],dtype=np.float32)
motion={}
for name in names:
 t=np.zeros((len(times),3),dtype=np.float32)
 if name=='Roof_and_eaves':t[2:8,1]=.84
 elif name.startswith('Column_'):t[4:6,1]=.29
 elif name!='Platform':
  direction={'Front_left':(0,0,.44),'Front_door':(0,0,.69),'Front_right':(0,0,.44),'Rear_enclosure':(0,0,-.45),'Left_enclosure':(-.48,0,0),'Right_enclosure':(.48,0,0)}[name]
  t[3:7]=direction
 motion[name]=t
j['materials'][0]['doubleSided']=True # expose section surfaces when walking around
# Build glTF, preserve original material and all three building textures, omit obstructive labels.
g={'asset':{'version':'2.0','generator':'Rural museum V8.7 component animation'},'scene':0,'scenes':[{'nodes':list(range(len(names)))}],'nodes':[],'meshes':[],'materials':[j['materials'][0]],'textures':j['textures'][:3],'images':[],'bufferViews':[],'accessors':[],'buffers':[{}],'animations':[]}
blob=bytearray()
def bv(raw,target=None):
 while len(blob)%4:blob.append(0)
 i=len(g['bufferViews']);d={'buffer':0,'byteOffset':len(blob),'byteLength':len(raw)}
 if target:d['target']=target
 g['bufferViews'].append(d);blob.extend(raw);return i
def ga(arr,typ,component,target=None,bounds=False):
 arr=np.ascontiguousarray(arr);a={'bufferView':bv(arr.tobytes(),target),'componentType':component,'count':len(arr),'type':typ}
 if bounds:a.update(min=arr.reshape(len(arr),-1).min(0).tolist(),max=arr.reshape(len(arr),-1).max(0).tolist())
 i=len(g['accessors']);g['accessors'].append(a);return i
for im in j['images'][:3]:g['images'].append({'mimeType':im['mimeType'],'name':im['name'],'bufferView':bv(view(im['bufferView']))})
for i,(v,f) in enumerate(groups):
 attrs={'POSITION':ga(v[:,:3], 'VEC3',5126,34962,True),'NORMAL':ga(v[:,3:6],'VEC3',5126,34962),'TEXCOORD_0':ga(v[:,6:8],'VEC2',5126,34962)}
 ids=ga(f.astype('<u2').flatten(),'SCALAR',5123,34963,True)
 g['meshes'].append({'name':names[i],'primitives':[{'attributes':attrs,'indices':ids,'material':0}]});g['nodes'].append({'mesh':i,'name':names[i]})
a=ga(times,'SCALAR',5126,bounds=True);anim={'name':'Disassemble_and_assemble','channels':[],'samplers':[]}
for i in range(1,len(names)):
 t=motion[names[i]];o=ga(t,'VEC3',5126);anim['samplers'].append({'input':a,'output':o,'interpolation':'LINEAR'});anim['channels'].append({'sampler':len(anim['samplers'])-1,'target':{'node':i,'path':'translation'}})
g['animations']=[anim]
while len(blob)%4:blob.append(0)
g['buffers'][0]['byteLength']=len(blob);js=json.dumps(g,separators=(',',':')).encode();js+=b' '*((-len(js))%4)
(out/'building-motion.glb').write_bytes(struct.pack('<4sII',b'glTF',2,28+len(js)+len(blob))+struct.pack('<I4s',len(js),b'JSON')+js+struct.pack('<I4s',len(blob),b'BIN\0')+blob)
# Native Quick Look asset, not auto-exported by model-viewer.
work=out/'source';work.mkdir(exist_ok=True)
for im in j['images'][:3]: (work/(im['name']+'.jpg')).write_bytes(view(im['bufferView']))
path=work/'building.usdc'
if path.exists():path.unlink()
s=Usd.Stage.CreateNew(str(path));UsdGeom.SetStageUpAxis(s,UsdGeom.Tokens.y);UsdGeom.SetStageMetersPerUnit(s,1.0)
s.SetStartTimeCode(0);s.SetEndTimeCode(690);s.SetTimeCodesPerSecond(30);s.SetFramesPerSecond(30);s.SetMetadata('autoPlay',False)
root=UsdGeom.Xform.Define(s,'/Building');s.SetDefaultPrim(root.GetPrim());Usd.ModelAPI(root.GetPrim()).SetKind('component')
mat=UsdShade.Material.Define(s,'/Building/Materials/BuildingSurface')
sh=UsdShade.Shader.Define(s,mat.GetPath().AppendChild('PreviewSurface'));sh.CreateIdAttr('UsdPreviewSurface');mat.CreateSurfaceOutput().ConnectToSource(sh.ConnectableAPI(),'surface');sh.CreateInput('diffuseColor',Sdf.ValueTypeNames.Color3f).Set(Gf.Vec3f(.5,.5,.5));sh.CreateInput('roughness',Sdf.ValueTypeNames.Float).Set(.9)
st=UsdShade.Shader.Define(s,mat.GetPath().AppendChild('stReader'));st.CreateIdAttr('UsdPrimvarReader_float2');st.CreateInput('varname',Sdf.ValueTypeNames.Token).Set('st');st.CreateOutput('result',Sdf.ValueTypeNames.Float2)
def tex(name,filename,colorspace):
 t=UsdShade.Shader.Define(s,mat.GetPath().AppendChild(name));t.CreateIdAttr('UsdUVTexture');t.CreateInput('file',Sdf.ValueTypeNames.Asset).Set(Sdf.AssetPath(filename));t.CreateInput('sourceColorSpace',Sdf.ValueTypeNames.Token).Set(colorspace);t.CreateInput('st',Sdf.ValueTypeNames.Float2).ConnectToSource(st.ConnectableAPI(),'result');t.CreateInput('wrapS',Sdf.ValueTypeNames.Token).Set('repeat');t.CreateInput('wrapT',Sdf.ValueTypeNames.Token).Set('repeat')
 for c in ['r','g','b']:t.CreateOutput(c,Sdf.ValueTypeNames.Float)
 t.CreateOutput('rgb',Sdf.ValueTypeNames.Float3);return t
d=tex('Diffuse','diffuse.jpg','sRGB');sh.GetInput('diffuseColor').ConnectToSource(d.ConnectableAPI(),'rgb')
r=tex('RoughnessMetallic','orm.jpg','raw');sh.GetInput('roughness').ConnectToSource(r.ConnectableAPI(),'g');sh.CreateInput('metallic',Sdf.ValueTypeNames.Float).ConnectToSource(r.ConnectableAPI(),'b')
nt=tex('Normal','normal.jpg','raw');nt.CreateInput('scale',Sdf.ValueTypeNames.Float4).Set(Gf.Vec4f(2,2,2,1));nt.CreateInput('bias',Sdf.ValueTypeNames.Float4).Set(Gf.Vec4f(-1,-1,-1,0));sh.CreateInput('normal',Sdf.ValueTypeNames.Normal3f).ConnectToSource(nt.ConnectableAPI(),'rgb')
for i,(v,f) in enumerate(groups):
 x=UsdGeom.Xform.Define(s,'/Building/'+names[i]);op=x.AddTranslateOp();op.Set(Gf.Vec3d(0,0,0))
 if i:
  for t,offset in zip(times,motion[names[i]]):op.Set(Gf.Vec3d(*offset.tolist()),float(t)*30)
 m=UsdGeom.Mesh.Define(s,x.GetPath().AppendChild('Mesh'));m.CreatePointsAttr(Vt.Vec3fArray.FromNumpy(v[:,:3].copy()));m.CreateFaceVertexCountsAttr(Vt.IntArray.FromNumpy(np.full(len(f),3,dtype=np.int32)));m.CreateFaceVertexIndicesAttr(Vt.IntArray.FromNumpy(f.astype(np.int32).flatten()));m.CreateSubdivisionSchemeAttr('none');m.CreateNormalsAttr(Vt.Vec3fArray.FromNumpy(v[:,3:6].copy()));m.SetNormalsInterpolation('vertex');m.CreateExtentAttr([Gf.Vec3f(*v[:,:3].min(0).tolist()),Gf.Vec3f(*v[:,:3].max(0).tolist())]);m.CreateDoubleSidedAttr(True)
 stuv=v[:,6:8].copy();stuv[:,1]=1-stuv[:,1];UsdGeom.PrimvarsAPI(m).CreatePrimvar('st',Sdf.ValueTypeNames.TexCoord2fArray,'vertex').Set(Vt.Vec2fArray.FromNumpy(stuv))
 UsdShade.MaterialBindingAPI.Apply(m.GetPrim()).Bind(mat)
s.GetRootLayer().Save(); dest=out/'building-motion.usdz'
if dest.exists():dest.unlink()
assert UsdUtils.CreateNewARKitUsdzPackage(Sdf.AssetPath(str(path)),str(dest))
ss=Usd.Stage.Open(str(dest));assert ss and ss.GetMetadata('autoPlay')==False
for i,name in enumerate(names):
 xx=UsdGeom.Xformable(ss.GetPrimAtPath('/Building/'+name))
 for t,offset in zip(times,motion[name]):
  mm=xx.GetLocalTransformation(float(t)*30);assert np.allclose(np.array(mm.ExtractTranslation()),offset,atol=1e-6)
print('Verified USDZ animated offsets and metadata:',dest)
