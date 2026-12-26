# V8.7 component demonstration
Retains the V8.6 native Quick Look route. Partitions the original visible mesh surfaces into 16 groups: platform, roof/eaves, eight column zones, and six front/rear/side enclosure groups. The column and enclosure boundaries are interpreted from mesh cross sections. No surveyed inner geometry or actual joinery is implied.
The platform never moves. The 23-second reversible transform animation moves roof, enclosures, and column groups in sequence, then returns all to their original poses. The original textured surface area is preserved within tolerance.
Rebuild with Python 3, NumPy, and usd-core in the environment:
```
PXR_PLUGINPATH_NAME="$PWD/v87/source" python v87/source/build.py v83/ancient-chinese-house-iphone-labels-v2.glb v87
```
V8.6 and V8.3.1 remain unchanged.
