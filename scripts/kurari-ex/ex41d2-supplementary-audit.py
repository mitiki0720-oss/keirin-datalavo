# Limited public supplementary evidence fetch, only date/venue pages, honor robots and stop on refusal.
import json, pathlib, urllib.request, urllib.parse, urllib.robotparser, urllib.error, re, time, hashlib, datetime, html, unicodedata, collections
from html.parser import HTMLParser
OUT=pathlib.Path('.tmp/ex41d2-supplement');OUT.mkdir(parents=True,exist_ok=True)
PRIOR=pathlib.Path('.tmp/ex41d-refined')
rows=json.loads((PRIOR/'remaining-holds.json').read_text())
archive=json.loads(pathlib.Path('.tmp/ex41d2-prior/additional-archive-evidence.json').read_text())
recovered={(r['raceKey'],r['carNo']) for r in archive}
targets=[r for r in rows if r['status']=='HOLD_NO_RACE_EVIDENCE' and (r['raceKey'],r['carNo']) not in recovered]
assert len(targets)==145
codes={'matsusaka':'47','beppu':'86','hofu':'63','ito':'37','iwakitaira':'13','maebashi':'22','aomori':'12','keiokaku':'27','ogaki':'44','shizuoka':'38','utsunomiya':'24','gifu':'43','takeo':'84','yahiko':'21'}
groups=collections.defaultdict(list)
for t in targets: groups[(t['date'],t['raceKey'].split(':')[1])].append(t)
ua='EX41D2-private-identity-audit/1.0'
host='https://www.oddspark.com'
manifest=[]; evidence=[]; failures=[]; raw_dir=OUT/'sources';raw_dir.mkdir(exist_ok=True)
def norm(s): return re.sub(r'\s+','',unicodedata.normalize('NFKC',str(s or '')))
def req(url):
    q=urllib.request.Request(url,headers={'User-Agent':ua,'Accept':'text/html,text/plain;q=0.9'})
    with urllib.request.urlopen(q,timeout=20) as r:
        if not r.url.startswith(host+'/'): raise ValueError('Unexpected redirect')
        b=r.read(5_000_001)
        if len(b)>5_000_000:raise ValueError('Response too large')
        return b,r.headers
class Parser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True);self.race=None;self.a=None;self.tr=None;self.td=None;self.events=[]
    def handle_starttag(self,tag,attrs):
        d=dict(attrs)
        if tag=='a':self.a={'href':d.get('href',''),'text':''}
        if tag=='tr':self.tr={'cells':[],'links':[]}
        if tag in ('td','th') and self.tr is not None:self.td=''
    def handle_data(self,s):
        if self.a is not None:self.a['text']+=s
        if self.td is not None:self.td+=s
    def handle_endtag(self,tag):
        if tag=='a' and self.a is not None:
            s=norm(self.a['text']);m=re.match(r'^第(\d{1,2})R',s)
            if m:self.race=int(m[1])
            if self.tr is not None:self.tr['links'].append(self.a)
            self.a=None
        if tag in ('td','th') and self.td is not None and self.tr is not None:
            self.tr['cells'].append(self.td.strip());self.td=None
        if tag=='tr' and self.tr is not None:
            self.events.append((self.race,self.tr));self.tr=None;self.td=None
def parse(body,headers):
    enc=headers.get_content_charset() or 'utf-8'
    txt=body.decode(enc,errors='replace')
    if '全レース出走表' not in txt and '全レース出走表' not in html.unescape(txt):
        for enc in ['cp932','euc_jp']:
            alt=body.decode(enc,errors='replace')
            if '全レース出走表' in alt:txt=alt;break
    p=Parser();p.feed(txt);return txt,p.events
def stamp():return datetime.datetime.now(datetime.timezone.utc).isoformat()
rp=urllib.robotparser.RobotFileParser();allowed=False
try:
    rb,_=req(host+'/robots.txt');rp.parse(rb.decode('utf-8','replace').splitlines());allowed=True
    (OUT/'robots.txt').write_bytes(rb)
except Exception as e:failures.append({'stage':'robots','error':str(e)})
stop=False
for (date,venue),ts in sorted(groups.items()):
    url=host+'/keirin/AllRaceList.do?'+urllib.parse.urlencode({'joCode':codes[venue],'kaisaiBi':date.replace('-','')})
    if stop or not allowed or not rp.can_fetch(ua,url):
        failures.append({'date':date,'venue':venue,'url':url,'error':'robots unavailable/disallowed or previous refusal; not fetched'});continue
    try:
        time.sleep(max(1.5,rp.crawl_delay(ua) or 0))
        body,headers=req(url);txt,events=parse(body,headers)
        # Check date displayed in title/body and venue name, not just query parameters.
        datepat=f'{int(date[5:7])}月{int(date[8:])}日'
        if datepat not in txt and date.replace('-','') not in txt:raise ValueError('Date missing in page')
        if norm(ts[0]['venue']) not in norm(txt):raise ValueError('Venue missing')
        h=hashlib.sha256(body).hexdigest();file=f'{date}-{venue}.html';(raw_dir/file).write_bytes(body)
        retrieved=stamp();matched=0
        for t in ts:
            rn=int(t['raceKey'].split(':')[-1]);car=int(t['carNo']);name=norm(t['rawName']);hits=[]
            for race,tr in events:
                if race!=rn:continue
                for a in tr['links']:
                    m=re.search(r'[?&]playerCd=(\d{6})(?:&|$)',html.unescape(a['href']))
                    if not m or norm(a['text'])!=name:continue
                    cs=[norm(c) for c in tr['cells']];ni=next((i for i,c in enumerate(cs) if c==name),-1)
                    if ni<1 or cs[ni-1]!=str(car) or ni+2>=len(cs):continue
                    term=cs[ni+1];pref=cs[ni+2]
                    if not re.fullmatch(r'\d{1,3}',term) or not pref:continue
                    hits.append({'id':m[1],'name':a['text'].strip(),'term':term,'prefecture':pref,'carNo':car,'raceKey':t['raceKey'],'playerUrl':urllib.parse.urljoin(host,a['href']),'url':url,'retrievedAt':retrieved,'sha256':h,'sourceKind':'ODDSPARK_ENTRY_SUPPLEMENT'})
            unique={json.dumps(x,sort_keys=True):x for x in hits}
            if len(unique)==1:evidence.append(next(iter(unique.values())));matched+=1
            else:failures.append({'raceKey':t['raceKey'],'carNo':car,'url':url,'error':'No unique exact row','matchCount':len(unique)})
        manifest.append({'date':date,'venue':venue,'url':url,'retrievedAt':retrieved,'sha256':h,'bytes':len(body),'sourceFile':file,'targetCount':len(ts),'matched':matched})
    except urllib.error.HTTPError as e:
        failures.append({'date':date,'venue':venue,'url':url,'error':str(e)})
        if e.code in (401,403,429):stop=True
    except Exception as e:failures.append({'date':date,'venue':venue,'url':url,'error':str(e)})
summary={'targetCount':len(targets),'venueDays':len(groups),'fetched':len(manifest),'matched':len(evidence),'unmatched':len(targets)-len(evidence),'robotsRetrieved':allowed,'stoppedOnRefusal':stop}
for name,v in [('summary.json',summary),('supplementary-evidence.json',evidence),('source-manifest.json',manifest),('failures.json',failures)]:
    (OUT/name).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print('EX41D2_SUPPLEMENT_SUMMARY',json.dumps(summary))
