"""STEP3-09 public source transport probe. Never generates forecasts or admits races."""
import hashlib, json, re, sys, urllib.request, urllib.error
from datetime import datetime, timezone, timedelta
from html.parser import HTMLParser
from pathlib import Path

JST=timezone(timedelta(hours=9))
TARGETS=[
 ("kdreams_calendar","https://keirin.kdreams.jp/kaisai/2026/12/10/",None),
 ("kdreams_utsunomiya12","https://keirin.kdreams.jp/utsunomiya/racedetail/2420261208030012/",("宇都宮","12","24")),
 ("kdreams_matsudo10","https://keirin.kdreams.jp/matsudo/racedetail/3120261210010010/",("松戸","10","31")),
 ("official_list","https://keirin.jp/pc/json?kaisaibikbn=0&kanyusyaflg=false&shccp=0&dispid=PJ0326&type=JSJ048",None),
]
def now(): return datetime.now(JST).isoformat(timespec="milliseconds")
def digest(b): return hashlib.sha256(b).hexdigest()
class Text(HTMLParser):
 def __init__(self):
  super().__init__(convert_charrefs=True);self.parts=[];self.title=[];self.skip=0;self.intitle=False
 def handle_starttag(self,tag,attrs):
  if tag in ("script","style"): self.skip+=1
  if tag=="title": self.intitle=True
 def handle_endtag(self,tag):
  if tag in ("script","style"): self.skip=max(0,self.skip-1)
  if tag=="title": self.intitle=False
 def handle_data(self,s):
  if not self.skip:
   self.parts.append(s.strip())
   if self.intitle:self.title.append(s.strip())
def parse_clock(raw,identity):
 p=Text();p.feed(raw);title=" ".join(p.title);body=" ".join(p.parts)
 venue,race,code=identity
 ok=venue in title and bool(re.search(r"(?<!\d)"+race+r"\s*R\b",title,re.I)) and ("2026年12月10日" in title or "2026年12月10日" in body)
 def field(label):
  values=set(re.findall(label+r"\s*[:：]?\s*([0-2]?\d:[0-5]\d)(?!\d)",body))
  values={v.zfill(5) for v in values if int(v.split(":")[0])<24}
  return next(iter(values)) if len(values)==1 else None
 start=field("発走予定(?:時刻|時間)?");deadline=field("投票締切(?:時刻|時間)?")
 if not ok:return {"identity_label_match":False,"scheduled":None,"deadline":None,"status":"HOLD_IDENTITY"}
 if not start or not deadline or deadline>=start:return {"identity_label_match":True,"scheduled":start,"deadline":deadline,"status":"HOLD_CLOCK"}
 return {"identity_label_match":True,"scheduled":start,"deadline":deadline,"status":"DISPLAY_LABELS_ONLY"}

class ClockStructure(HTMLParser):
 def __init__(self):
  super().__init__(convert_charrefs=True);self.stack=[];self.rows=[];self.skip=0
 def handle_starttag(self,tag,attrs):
  if tag in ("script","style"): self.skip+=1
  if tag not in ("area","base","br","col","embed","hr","img","input","link","meta","param","source","track","wbr"):
   a=dict(attrs);cls=".".join(re.findall(r"[A-Za-z0-9_-]+",a.get("class",""))[:4]);ident=re.sub(r"[^A-Za-z0-9_-]","",a.get("id",""))[:50];self.stack.append((tag,tag+("."+cls if cls else "")+("#"+ident if ident else "")))
 def handle_endtag(self,tag):
  if tag in ("script","style"): self.skip=max(0,self.skip-1)
  for i in range(len(self.stack)-1,-1,-1):
   if self.stack[i][0]==tag:self.stack=self.stack[:i];break
 def handle_data(self,s):
  if not self.skip and s.strip():self.rows.append((s.strip(),"/".join(x[1] for x in self.stack[-8:])))
def clock_structure(html):
 p=ClockStructure();p.feed(html)
 results=[]
 for i,(s,path) in enumerate(p.rows):
  if not re.search("発走予定|投票締切",s):continue
  if len(results)>=24:break
  nxt=p.rows[i:i+5]
  labels=re.findall(r"発走予定(?:時刻|時間)?|投票締切(?:時刻|時間)?|[0-2]?\d:[0-5]\d"," ".join(x[0] for x in nxt))
  results.append({"path":path,"tokens":labels,"following_paths":[x[1] for x in nxt[1:3]]})
 return results

class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args,**kw): return None
def probe(name,url,identity,entries):
 rec={"name":name,"url":url,"started_at_jst":now(),"http_status":None,"body_sha256":None,"body_bytes":None,"status":"HOLD_TRANSPORT","admitted":False}
 try:
  req=urllib.request.Request(url,headers={"User-Agent":"INDEX08 source connectivity audit (read-only)","Accept":"text/html,application/json"})
  with urllib.request.build_opener(NoRedirect()).open(req,timeout=18) as res:
   rec["http_status"]=res.status;rec["content_type"]=res.headers.get("Content-Type");rec["server_date"]=res.headers.get("Date")
   b=res.read(4_000_001)
   if len(b)>4_000_000: raise ValueError("body size limit")
   rec.update(body_sha256=digest(b),body_bytes=len(b),status="BODY_READ_NOT_AUTHENTICATED")
   if name=="official_list":
    obj=json.loads(b);rec["json_object"]=isinstance(obj,dict);rec["status"]="JSON_READ_NOT_AUTHENTICATED" if isinstance(obj,dict) else "HOLD_SCHEMA"
   elif identity:
    enc=res.headers.get_content_charset() or "utf-8"
    try: html=b.decode(enc)
    except (UnicodeError,LookupError): html=b.decode("cp932")
    rec.update(parse_clock(html,identity)); rec['clock_structure']=clock_structure(html)
    if entries.get("date")=="2026-12-10":
     match=[r for v in entries.get("venues",[]) if str(v.get("venueCode"))==identity[2] for r in v.get("races",[]) if str(r.get("raceNumber"))==identity[1]]
     if len(match)==1:
      meta=match[0].get("raceMeta",{});rec["saved_feed_schedule"]=meta.get("startTime");rec["saved_feed_deadline"]=meta.get("deadlineTime")
      rec["saved_feed_clock_match"]=bool(rec.get("scheduled") and rec.get("deadline") and rec["scheduled"]==meta.get("startTime") and rec["deadline"]==meta.get("deadlineTime"))
 except urllib.error.HTTPError as e:rec["http_status"]=e.code;rec["error_type"]="HTTPError"
 except Exception as e:rec["error_type"]=type(e).__name__
 rec["completed_at_jst"]=now()
 return rec
def test():
 base="<html><title>宇都宮競輪 12R 2026年12月10日</title><p>発走予定 <b>15:30</b></p><p>投票締切 15:25</p></html>"
 i=("宇都宮","12","24")
 cases=[(base,"DISPLAY_LABELS_ONLY"),(base.replace("12R","2R"),"HOLD_IDENTITY"),(base.replace("2026年12月10日","2026年12月09日"),"HOLD_IDENTITY"),(base.replace("投票締切","更新"),"HOLD_CLOCK"),(base.replace("15:25","15:30"),"HOLD_CLOCK"),(base+"発走予定 15:31","HOLD_CLOCK"),(base.replace("15:30","29:30"),"HOLD_CLOCK"),(base.replace("発走予定","実発走"),"HOLD_CLOCK"),(base+"<script>発走予定 13:00</script>","DISPLAY_LABELS_ONLY")]
 for s,expected in cases:
  if parse_clock(s,i)["status"]!=expected:raise RuntimeError("clock parser test failed")
 print("SOURCE_LABEL_TESTS_PASS="+str(len(cases)))
if __name__=="__main__":
 if not __debug__:raise SystemExit("optimized execution forbidden")
 test()
 entries=json.loads(Path("public/data/races/keirin-jp-entries.generated.json").read_text(encoding="utf-8"))
 receipts=[probe(n,u,i,entries) for n,u,i in TARGETS]
 obj={"schema":"INDEX08_STEP309_SOURCE_TRANSPORT_1","scope":"DRY_RUN_ONLY","raw_retained":False,"real_forward_r":0,"formal_adoptions":0,"actual_start":None,"clock_evidence":"NOT_A_SEAL","receipts":receipts}
 b=(json.dumps(obj,ensure_ascii=False,sort_keys=True,indent=2)+"\n").encode()
 Path("source-transport-receipt.json").write_bytes(b)
 print(b.decode());print("SOURCE_TRANSPORT_RECEIPT_SHA256="+digest(b))
