# V8.6 building sectional animation
Derived from the unmodified V8.3.1 mesh, splitting surface triangles along two horizontal planes. It is an interpretive sectional demonstration, not measured component reconstruction. All original building surface and textures are retained; original annotation boards have been omitted.
Rebuild with Python 3, numpy, usd-core:
```
PXR_PLUGINPATH_NAME="$PWD/v86/source" python v86/source/build.py v83/ancient-chinese-house-iphone-labels-v2.glb v86
```
GLB contains a 14-second animation. USDZ contains same transform animation with Apple stage metadata autoPlay=false, allowing Quick Look's native playback UI on supported devices. Platform is static at ground Y=0.
V8.3.1 remains untouched.
