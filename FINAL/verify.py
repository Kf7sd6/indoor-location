"""Replay the portable C++ MAP filter with the pseudonymous scan archive."""
from pathlib import Path
import json, tempfile, subprocess, os, shlex

root = Path(__file__).resolve().parent
data = root / 'data'
rows = [json.loads(line) for line in (data/'scans.jsonl').read_text().splitlines()]
assert len(rows) == 150 and sum(len(r['points']) for r in rows) == 3321
expected = (data/'expected.txt').read_text().splitlines()
program = ['''#include "map_filter.h"
#include <iostream>
int main(){
    roommap::Filter f{};
    auto emit=[&](int i){std::cout<<(i<0?"?":roommap::bundledRooms[i].name)<<std::endl;};
''']
prev = None
for row in rows:
    if row['diagnostic']:
        continue
    if row['boot'] != prev:
        program.append('f=roommap::Filter{};')
    prev = row['boot']
    points = []
    for p in row['points']:
        if p['mobile'] or p['board_ap'] or p['channel'] not in (1,2,3,4,5,6,7,10,11):
            continue
        address = ','.join(map(str,bytes.fromhex(p['ap_id'])))
        points.append('{{%s},%d}' % (address,p['rssi']))
    program.append('{const Point x[]={%s};emit(f.infer(x,%d,%d));}' %
                   (','.join(points),len(points),row['end_ms']))
program.append('}')
with tempfile.TemporaryDirectory() as work:
    exe = Path(work)/'replay'
    subprocess.run([*shlex.split(os.environ.get('CXX','g++')),'-std=c++17','-I',root/'firmware/src','-x','c++','-','-o',exe],
                   input='\n'.join(program),text=True,check=True)
    actual = subprocess.check_output([exe],text=True).splitlines()
print('Matched',sum(a==b for a,b in zip(actual,expected)),'of',len(expected))
if actual != expected or len(actual)!=149:
    raise SystemExit(1)
