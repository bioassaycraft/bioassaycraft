"""python pack_gaia.py /path/to/catalog-gaia-dr3-weeny.tar.gz
Requires numpy. Source, frame conventions and attribution in README.md.
"""
import hashlib
import struct
import sys
import tarfile
from pathlib import Path

import numpy as np

source = Path(sys.argv[1])
assert hashlib.sha256(source.read_bytes()).hexdigest() == 'dab09fd40ce61543eaf1846af8d6931f1da1b77c224b9872a7d5aaa6ddb20c24'
with tarfile.open(source, 'r:gz') as archive:
    stream = next(m for m in archive if m.name.endswith('/particles_000000.bin'))
    raw = archive.extractfile(stream).read()
assert struct.unpack_from('>iii', raw) == (-1, 3, 1939279)
# Gaia Sky v3: three doubles, eleven floats (G, M, ABGR at 6..8), id, UTF-16 names.
record = struct.Struct('>ddd24xffI8xqI')
sid_list=np.empty(1939279,dtype='int64')
offset = 12
data = np.empty((1939279, 6))
n = 0
for _ in range(len(data)):
    y, z, x, g, absolute, color, sid, length = record.unpack_from(raw, offset)
    offset += record.size
    names = raw[offset:offset+length*2]
    offset += length*2
    if sid <= 120000 or b'\0H\0I\0P\0 ' in names:
        continue
    sid_list[n]=sid
    data[n] = (x, y, z, g, absolute, color)
    n += 1
assert offset == len(raw)
x,y,z,g,absolute,color = data[:n].T
distance = np.sqrt(x*x+y*y+z*z)/9460730.47258
valid = np.isfinite(distance+g+absolute) & (distance>0) & (distance<65536)
ids = np.flatnonzero(valid)
order = ids[np.argsort(g[ids],kind='stable')[:1048576]]
assert len(order)==1048576
assert np.median(abs(g[order]-absolute[order]-5*np.log10(distance[order]/32.6156)))<0.01
ra = np.arctan2(y[order],x[order])/(2*np.pi)%1
dec = np.arctan2(z[order],np.hypot(x[order],y[order]))/np.pi+.5
packed = np.empty((len(order),4),dtype='<u2')
packed[:,0] = np.rint(ra*65535)
packed[:,1] = np.rint(dec*65535)
packed[:,2] = np.rint(np.log2(distance[order]+1)*4095)
rgb = color[order].astype(np.int64)
warmth = ((rgb&255)-((rgb>>16)&255)+255)//2
packed[:,3] = np.clip(np.rint((absolute[order]+12)*8),0,255).astype(int)+256*warmth
sector = (ra*8).astype(int)+8*np.minimum(3,(dec*4).astype(int))
sector[:32768]=32
out = Path('data/halo')
out.mkdir(exist_ok=True)
for i in range(33):
    packed[sector==i].tofile(out/f'{i:02d}.bin')
print(n, 'eligible before cuts',len(order),'selected',g[order[[0,-1]]],np.bincount(sector))

# Compact, non-quantized distance index for years within a human lifetime.
# Keep 64-bit Gaia IDs lossless. The halo tiles remain unchanged.
near=order[distance[order]<=160]
with Path('data/near.bin').open('wb') as stream:
    for i in near:
        stream.write(struct.pack('<qffff',sid_list[i],x[i]/9460730.47258,y[i]/9460730.47258,z[i]/9460730.47258,absolute[i]))
print('nearby',len(near),len(set(sid_list[near])))
