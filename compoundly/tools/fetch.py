import time
# Step 1: pick funds from AMFI list, download full NAV history from mfapi
import re,json,os,sys,urllib.request,concurrent.futures as cf
D=sys.argv[1]
def norm(c):
    c=c.replace('Equity Schemes -','Equity Scheme -').replace('Hybrid Schemes -','Hybrid Scheme -')
    t=c.split(' - ',1)[-1].lower()
    if c.startswith('Equity Scheme'):
        for k,v in [('large & mid','Large & Mid Cap'),('large cap','Large Cap'),('mid cap','Mid Cap'),('small cap','Small Cap'),('flexi','Flexi Cap'),('multi cap','Multi Cap'),('focused','Focused'),('value','Value'),('contra','Contra'),('elss','ELSS Tax Saver'),('dividend','Dividend Yield'),('sector','Sector & Theme'),('themat','Sector & Theme')]:
            if k in t: return 'Equity',v
    if c.startswith('Hybrid Scheme'):
        for k,v in [('aggressive','Aggressive Hybrid'),('balanced advantage','Balanced Advantage'),('dynamic asset','Balanced Advantage'),('multi asset','Multi Asset'),('equity savings','Equity Savings')]:
            if k in t: return 'Hybrid',v
    if c in ('Other Scheme - Index Funds','Index Funds - Equity Funds'): return 'Index','Index'
    return None
DEBT=re.compile(r'gilt|g-sec|gsec|sdl|bond|debt|crisil|ibx|t-bill|tbill|money market|liquid|psu|target maturity|treasury|corporate|aaa|maturity|\b20[2-4]\d\b',re.I)
funds={};cat=None
for line in open(f'{D}/NAVAll.txt',encoding='utf-8',errors='ignore'):
    line=line.strip();m=re.match(r'^Open Ended Schemes\((.*)\)$',line)
    if m: cat=norm(m.group(1));continue
    p=line.split(';')
    if len(p)==8 and p[0].isdigit() and cat and p[4].strip().lower().startswith('direct') and 'growth' in p[5].lower():
        name=p[3].strip()
        if cat[0]=='Index' and DEBT.search(name): continue
        if re.search(r'idcw|dividend payout|bonus',name,re.I) and 'dividend yield' not in name.lower(): continue
        funds[p[0]]={'code':int(p[0]),'name':name,'type':cat[0],'cat':cat[1],'isin':p[1].strip()}
print('picked',len(funds))
os.makedirs(f'{D}/hist',exist_ok=True)
def get(c):
    f=f'{D}/hist/{c}.json'
    if os.path.exists(f): return
    for i in range(6):
        try:
            j=json.load(urllib.request.urlopen(f'https://api.mfapi.in/mf/{c}',timeout=60))
            json.dump(j,open(f,'w'));return
        except Exception as e: err=e;time.sleep(3*2**i)   # wait longer each time if the site says slow down
    print('fail',c,err)
with cf.ThreadPoolExecutor(4) as ex: list(ex.map(get,funds))
json.dump(funds,open(f'{D}/picked.json','w'))
