"""python extensions.py hygdata_v41.csv exo.csv (see README for NASA TAP query)."""
import pathlib,csv,json,sys
rows={int(r['id']):r for r in csv.DictReader(open(sys.argv[1]))}
def read(p):return json.loads(p.read_text())
def write(p,obj):p.write_text(json.dumps(obj,separators=(',',':')))
hips=set()
for p in sorted(pathlib.Path('data').glob('??.json')):
 stars=read(p)
 hips.update(s[1] for s in stars if s[1])
 write(p.with_name('v'+p.name),[[round(float(rows[s[2]][k])*326156000) for k in ('vx','vy','vz')] for s in stars])
systems={}
for r in csv.DictReader(open(sys.argv[2])):
 if len(r['hip_name'].split())!=2 or not r['hip_name'].split()[1].isdigit(): continue
 hip=int(r['hip_name'].split()[-1])
 if hip in hips:
  systems.setdefault(hip,[]).append([r['pl_name'],*[float(r[k]) if r[k] else None for k in ('pl_orbper','pl_orbsmax','pl_rade')],r['discoverymethod'],r['disc_year']])
write(pathlib.Path('data/systems.json'),systems)
print(len(systems),sum(map(len,systems.values())))
