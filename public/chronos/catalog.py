"""Run with Python 3, from this directory, to rebuild the HYG subset."""
import csv,json,sys,pathlib
def pack(r):
 return [r['proper'] or r['bf'].strip(),int(r['hip'] or 0),int(r['id']),*[round(float(r[k])*3.26156,5) for k in ['x','y','z']],float(r['absmag']),r['spect'],float(r['ci'] or 0.65)]
with open(sys.argv[1],encoding='utf8') as f:
 rows=[r for r in csv.DictReader(f) if 0<=float(r['dist'])<100000 and r['absmag'] and (float(r['dist'])<50 or float(r['mag'])<=6.5 or r['proper'])]
 rows.sort(key=lambda r:float(r['dist']))
data=list(map(pack,rows))
data[0][3]=0.0
print(len(data),data[0])
for i in range(0,len(data),1400):
 pathlib.Path('data/%02d.json'%(i//1400)).write_text(json.dumps(data[i:i+1400],separators=(',',':')))
