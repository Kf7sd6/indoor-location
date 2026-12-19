"""Offline experiments with fixed reference fingerprints. Run python evaluate_v2.py."""
import csv, json, math, statistics as st
from collections import Counter, defaultdict, deque
from pathlib import Path
base=Path(__file__).parent
data=base.parent/'data'
model=json.loads((data/'profiles.json').read_text())
groups=defaultdict(list)
for line in (data/'scans.jsonl').read_text().splitlines():
    r=json.loads(line)
    if not r['diagnostic']:
        groups[(r['boot'],r['series'])].append(r)
for g in groups.values():
    g.sort(key=lambda x:x['ordinal'])
    assert [x['ordinal'] for x in g]==list(range(1,len(g)+1))
    assert len({x['room'] for x in g})==1

def scores(r,clip=False):
    x={p['ap_id']:p['rssi'] for p in reversed(r['points'][:96])}
    values={}
    for name,m in model.items():
        hits=len(x.keys()&m.keys())
        diffs=[min(abs(x[a]-v),16 if clip else math.inf) if a in x else 22 for a,v in m.items()]
        values[name]=math.sqrt(st.mean(t*t for t in diffs)) if hits>=3 and 2*hits>=len(m) else math.inf
    return values

def choose(d):
    a,b=sorted(d,key=d.get)[:2]
    return a if d[a]<=16 and d[b]-d[a]>=2 else '?'

def stabilize(pairs,width,required=2,ttl=20000):
    votes=deque(maxlen=width)
    active='?'
    seen=None
    for t,label in pairs:
        if votes and t-votes[-1][0]>10000:
            votes.clear()
        if seen is not None and t-seen>=ttl:
            active='?'
        votes.append((t,label))
        if label!='?' and (active==label or sum(v==label for _,v in votes)>=required):
            if label!=active:
                votes.clear()
                votes.append((t,label))
            active=label
            seen=t
        yield active

def run(g):
    ds=list(map(scores,g))
    raw=list(map(choose,ds))
    clipped=[choose(scores(r,True)) for r in g]
    med=[choose({k:st.median(d[k] for d in ds[i-2:i+1]) for k in model}) if i>=2 else raw[i] for i in range(len(g))]
    def smooth(labels,w,n=2):
        return list(stabilize(zip([r['end_ms'] for r in g],labels),w,n))
    return dict(raw=raw,clip=clipped,median=med,two=smooth(raw,2),three=smooth(raw,3,3),
                vote=smooth(raw,3),median_two=smooth(med,2),clip_vote=smooth(clipped,3))

def metrics(rows):
    ok=sum(a==b for a,b in rows)
    unknown=sum(b=='?' for _,b in rows)
    return ok,len(rows)-ok-unknown,unknown

def main():
    results=defaultdict(list)
    allrows=[]
    for g in groups.values():
        name=g[0]['room']
        levels=defaultdict(list)
        for r in g:
            for p in r['points']:
                if not (p['mobile'] or p['board_ap']):levels[p['ap_id']].append(p['rssi'])
        freq=[v for v in levels.values() if 3*len(v)>=2*len(g)]
        print(name,'scans',len(g),'readings',sum(r['found'] for r in g),'stable',len(freq),'median span',st.median(max(v)-min(v) for v in freq))
        methods=run(g)
        for k,vals in methods.items():
            results[k].extend((name,v) for v in vals)
        for i,r in enumerate(g):
            allrows.append([name,r['ordinal'],r['found'],r['end_ms']-g[0]['end_ms'],*[m[i] for m in methods.values()]])
    assert [x[4] for x in allrows]==[r['predicted'] for r in csv.DictReader((data/'replay.csv').open(encoding='utf-8-sig'))]
    for k,rows in results.items():
        print(k, metrics(rows),*[metrics([p for p in rows if p[0]==n]) for n in ('554','hall','kitchen')])
    ordered=sum(groups.values(),[])
    assert len({r['boot'] for r in ordered})==1
    assert all(a['end_ms']<b['end_ms'] for a,b in zip(ordered,ordered[1:]))
    continuous=run(ordered)['vote']
    print('continuous vote', metrics([(r['room'],v) for r,v in zip(ordered,continuous)]))
    for row,label in zip(allrows,continuous):row.append(label)
    with (data/'evaluation-v2.csv').open(encoding='utf-8-sig') as ref:
        assert list(csv.reader(ref))[1:]==[list(map(str,row)) for row in allrows]
    print('Verified all 37 rows of evaluation-v2.csv')
    with (base/'recomputed.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f);w.writerow(['room','scan','found','elapsed_ms',*methods,'vote_continuous']);w.writerows(allrows)
    # Stress test only. The time between sessions is deliberately compressed.
    for a in groups.values():
        for b in groups.values():
            if a is b:continue
            seq=[dict(r,end_ms=i*5000) for i,r in enumerate(a+b)]
            m=run(seq)
            print(a[0]['room'],'->',b[0]['room'],[(k,v[len(a):].index(b[0]['room'])*5 if b[0]['room'] in v[len(a):] else None) for k,v in m.items() if k in ('raw','two','vote','three')])
if __name__=='__main__':main()
