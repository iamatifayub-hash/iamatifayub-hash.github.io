# Step 2: compute metrics + scores -> out/funds.json and out/nav/<code>.json
import json,os,sys,re,math,statistics as st,datetime as dt,collections
D,O=sys.argv[1],sys.argv[2]
os.makedirs(f'{O}/nav',exist_ok=True)
picked=json.load(open(f'{D}/picked.json'))
terraw=json.load(open(f'{D}/ter_map.json'))
STOP={'fund','plan','direct','growth','the','scheme','option','regular','an','open','ended'}
def key(n):
    n=n.lower().replace('&',' and ').replace('nifty50','nifty 50')
    n=re.split(r'\s-\s(direct|regular)',n)[0]
    return ' '.join(w for w in re.findall(r'[a-z0-9]+',n) if w not in STOP)
TER={key(k):float(v['ter']) for k,v in terraw.items() if v['ter'] not in (None,'')}
P=lambda s:dt.datetime.strptime(s,'%d-%m-%Y').date()
TODAY=None;F={}
for c,meta in picked.items():
    try: j=json.load(open(f'{D}/hist/{c}.json'))
    except Exception: continue   # download failed for this fund, skip it this time
    s=sorted((P(x['date']),float(x['nav'])) for x in j.get('data',[]) if float(x['nav'])>0)
    if len(s)<60: continue
    meta=dict(meta);meta['amc']=j.get('meta',{}).get('fund_house','').replace(' Mutual Fund','')
    F[c]=(meta,s)
TODAY=max(s[-1][0] for _,s in F.values())
F={c:v for c,v in F.items() if (TODAY-v[1][-1][0]).days<=20}   # drop dead / merged funds
_best={}
for c,(m,s) in F.items():   # same fund listed twice: keep longest history
    k=m['name'].lower().strip()
    if k not in _best or s[0][0]<F[_best[k]][1][0][0]: _best[k]=c
F={c:F[c] for c in _best.values()}
def at(s,d):  # last nav on or before d
    lo,hi=0,len(s)-1
    if s[0][0]>d: return None
    while lo<hi:
        m=(lo+hi+1)//2
        if s[m][0]<=d: lo=m
        else: hi=m-1
    return s[lo][1]
def yago(d,y):
    try: return d.replace(year=d.year-y)
    except ValueError: return d.replace(year=d.year-y,day=28)
def cagr(s,y):
    a=at(s,yago(s[-1][0],y))
    if a is None or s[0][0]>yago(s[-1][0],y)+dt.timedelta(days=7): return None
    return (s[-1][1]/a)**(1/y)-1
def monthly(s):
    m={}
    for d,v in s: m[(d.year,d.month)]=v
    return m
TOUGH=[('covid','Covid crash 2020',dt.date(2020,2,19),dt.date(2020,3,23)),
       ('y22','2022 slide',dt.date(2021,10,18),dt.date(2022,6,17)),
       ('y24','2024-25 correction',dt.date(2024,9,26),dt.date(2025,3,3))]
R={}
for c,(m,s) in F.items():
    r={'code':m['code'],'name':m['name'],'amc':m['amc'],'type':m['type'],'cat':m['cat']}
    r['since']=s[0][0].isoformat();r['age']=round((s[-1][0]-s[0][0]).days/365.25,1)
    r['nav']=s[-1][1];r['navDate']=s[-1][0].isoformat()
    for y in (1,3,5,10): r[f'r{y}']=cagr(s,y)
    r['rAll']=(s[-1][1]/s[0][1])**(365.25/max((s[-1][0]-s[0][0]).days,1))-1 if r['age']>=1 else None
    mm=monthly(s);ks=sorted(mm)[:-1]+[sorted(mm)[-1]]
    mr=[(ks[i],mm[ks[i]]/mm[ks[i-1]]-1) for i in range(1,len(ks))]
    r['_mr']=dict(mr);r['_mm']=mm
    last36=[x for _,x in mr[-36:]]
    r['vol']=st.pstdev(last36)*math.sqrt(12) if len(last36)>=24 else None
    r['upm']=sum(1 for x in last36 if x>0)/len(last36) if len(last36)>=24 else None
    cut=yago(s[-1][0],5);pk=0;dd=0
    for d,v in s:
        if d<cut: continue
        pk=max(pk,v);dd=min(dd,v/pk-1)
    r['mdd']=dd if r['age']>=1 else None
    for k,_,a,b in TOUGH:
        va,vb=at(s,a),at(s,b)
        r['t_'+k]=(vb/va-1) if (va and s[0][0]<=a) else None
    t=TER.get(key(m['name']))
    if t is None:  # loose match: same words set
        kk=set(key(m['name']).split())
        cands=[v for k2,v in TER.items() if set(k2.split())==kk]
        t=cands[0] if len(cands)==1 else None
    r['ter']=t
    if m['type']=='Index':
        n=re.sub(r'(?i)^.*?(?=\b(nifty|bse|s&p|sensex|crisil|msci)\b)','',m['name'])
        n=re.sub(r'(?i)index\s*fund.*$','',n).lower().replace('nifty50','nifty 50').replace('sensex','bse sensex').replace('bse bse','bse')
        ix=' '.join(re.findall(r'[a-z0-9]+',n)) or None
        r['index']={'nifty':'nifty 50','bse sensex 30':'bse sensex'}.get(ix,ix)
    R[c]=r
# category medians: monthly returns, rolling 3y, and stats
bycat=collections.defaultdict(list)
for c,r in R.items(): bycat[(r['type'],r['cat'])].append(c)
def roll3(mm):
    ks=sorted(mm);out={}
    for k in ks:
        k0=(k[0]-3,k[1])
        if k0 in mm: out[k]=(mm[k]/mm[k0])**(1/3)-1
    return out
CAT={}
for ck,cs in bycat.items():
    rl={c:roll3(R[c]['_mm']) for c in cs}
    allk=sorted({k for v in rl.values() for k in v})
    med={k:st.median([v[k] for v in rl.values() if k in v]) for k in allk if sum(1 for v in rl.values() if k in v)>=3}
    mmed={}
    mk=sorted({k for c in cs for k in R[c]['_mr']})
    for k in mk:
        xs=[R[c]['_mr'][k] for c in cs if k in R[c]['_mr']]
        if len(xs)>=3: mmed[k]=st.median(xs)
    for c in cs:
        r=R[c];recent=[k for k in sorted(rl[c]) if k in med][-60:]
        r['cons']=None if ck[0]=='Index' else sum(1 for k in recent if rl[c][k]>med[k])/len(recent) if len(recent)>=12 else None
        r['consN']=len(recent)
        dm=[k for k in list(r['_mr'])[-60:] if k in mmed and mmed[k]<0]
        r['dcap']=(sum(r['_mr'][k] for k in dm)/sum(mmed[k] for k in dm)) if len(dm)>=6 else None
    def md(f):
        xs=[R[c][f] for c in cs if R[c].get(f) is not None]
        return st.median(xs) if len(xs)>=3 else None
    CAT['|'.join(ck)]={'n':len(cs),**{f:md(f) for f in ['r1','r3','r5','r10','vol','mdd','ter','upm','t_covid','t_y22','t_y24']}}
# index tracking: annualised std of daily return gap vs same-index peer median (last 1y)
ixg=collections.defaultdict(list)
for c,r in R.items():
    if r['type']=='Index' and r.get('index'): ixg[r['index'].replace(' ','')].append(c)
for g,cs in ixg.items():
    if len(cs)<3:
        for c in cs: R[c]['track']=None; R[c]['peers']=len(cs)
        continue
    cut=yago(TODAY,1)
    ser={c:{d:v for d,v in F[c][1] if d>=cut} for c in cs}
    days=sorted(set.intersection(*[set(v) for v in ser.values() if len(v)>150])) if any(len(v)>150 for v in ser.values()) else []
    for c in cs:
        R[c]['peers']=len(cs)
        if len(ser[c])<150 or len(days)<100: R[c]['track']=None;continue
        gaps=[]
        for a,b in zip(days,days[1:]):
            rs=[ser[x][b]/ser[x][a]-1 for x in cs if a in ser[x] and b in ser[x]]
            if len(rs)>=3 and a in ser[c] and b in ser[c]: gaps.append(ser[c][b]/ser[c][a]-1-st.median(rs))
        R[c]['track']=st.pstdev(gaps)*math.sqrt(250) if len(gaps)>=100 else None
# scores
def pct(cs,f,higher=True):
    xs=sorted(R[c][f] for c in cs if R[c].get(f) is not None)
    out={}
    for c in cs:
        v=R[c].get(f)
        if v is None or len(xs)<3: out[c]=None;continue
        below=sum(1 for x in xs if x<v);eq=sum(1 for x in xs if x==v)
        p=(below+0.5*eq)/len(xs)*100
        out[c]=p if higher else 100-p
    return out
def avg(xs,w=None):
    w=w or [1]*len(xs);p=[(x,ww) for x,ww in zip(xs,w) if x is not None]
    return sum(x*ww for x,ww in p)/sum(ww for _,ww in p) if p else None
W={'growth':{'ret':40,'cons':25,'risk':10,'track':10,'cost':15},
   'safety':{'ret':10,'cons':25,'risk':40,'track':15,'cost':10},
   'cost':{'ret':20,'cons':15,'risk':15,'track':5,'cost':45}}
WI={'growth':{'trk':60,'cost':40},'safety':{'trk':60,'cost':40},'cost':{'trk':30,'cost':70}}
for ck,cs in bycat.items():
    if ck[0]=='Index':
        for g,gcs in ixg.items():
            pt=pct(gcs,'track',False);pc=pct(gcs,'ter',False)
            for c in gcs: R[c]['parts']={'trk':pt[c],'cost':pc[c],'size':None}
        allc=pct(cs,'ter',False)
        for c in cs:
            p=R[c].setdefault('parts',{'trk':None,'cost':None,'size':None})
            if p['cost'] is None: p['cost']=allc[c]
        continue
    p1,p3,p5=pct(cs,'r1'),pct(cs,'r3'),pct(cs,'r5')
    pcn=pct(cs,'cons');pv,pd,pdc=pct(cs,'vol',False),pct(cs,'mdd'),pct(cs,'dcap',False)
    pc=pct(cs,'ter',False)
    for c in cs:
        R[c]['parts']={'ret':avg([p1[c],p3[c],p5[c]],[1,2,2]),'cons':pcn[c],'risk':avg([pv[c],pd[c],pdc[c]]),
            'track':min(R[c]['age']/10,1)*100,'cost':pc[c],'size':None}
for c,r in R.items():
    p=r['parts'];ww=WI if r['type']=='Index' else W;r['score']={}
    for mood,w in ww.items():
        main='trk' if r['type']=='Index' else 'ret'
        if p.get(main) is None and not (r['type']=='Index' and p.get('cost') is not None and r['age']>=1): r['score'][mood]=None;continue
        r['score'][mood]=round(avg([p[k] for k in w],[w[k] for k in w]))
    if r['type']=='Index' and r['age']<1: r['score']={k:None for k in r['score']}
# write
out=[]
for c,r in R.items():
    mm=r.pop('_mm');r.pop('_mr')
    ks=sorted(mm)
    json.dump({'s':'%d-%02d'%ks[0],'v':[round(mm[k],4) for k in ks]},open(f'{O}/nav/{c}.json','w'),separators=(',',':'))
    for k,v in list(r.items()):
        if isinstance(v,float): r[k]=round(v,5)
    r['parts']={k:(None if v is None else round(v)) for k,v in r['parts'].items()}
    out.append(r)
for v in CAT.values():
    for k in v:
        if isinstance(v[k],float): v[k]=round(v[k],5)
json.dump({'asOf':TODAY.isoformat(),'tough':[[k,n,a.isoformat(),b.isoformat()] for k,n,a,b in TOUGH],'cats':CAT,'funds':out},open(f'{O}/funds.json','w'),separators=(',',':'))
print('funds',len(out),'ter matched',sum(1 for r in out if r['ter'] is not None),'scored',sum(1 for r in out if r['score']['growth'] is not None),'asOf',TODAY)
