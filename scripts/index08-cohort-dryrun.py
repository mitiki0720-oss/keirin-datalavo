"""Read-only full-day structural audit, no model execution, no admission."""
import importlib.util, json, re, math, time, hashlib, urllib.parse, urllib.request
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
spec=importlib.util.spec_from_file_location("prior",Path(__file__).with_name("index08-source-transport-dryrun.py"))
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
DAY="20261210"; BASE="https://keirin.kdreams.jp"
def clean(x):return str(x).strip() if x is not None else ""
def day(x):return re.sub(r"[^0-9]","",clean(x))[:8]
def url(enc,kind):return "https://keirin.jp/pc/json?"+urllib.parse.urlencode({"encp":enc,"type":kind})
def get_html(url):
 rec={"url":url,"started_at_jst":p.now(),"http_status":None}
 try:
  req=urllib.request.Request(url,headers={"User-Agent":"INDEX08 source connectivity audit (read-only)","Accept":"text/html"})
  with urllib.request.build_opener(p.NoRedirect()).open(req,timeout=15) as r:
   rec["http_status"]=r.status;rec["server_date"]=r.headers.get("Date")
   b=r.read(4_000_001)
   if len(b)>4_000_000:raise ValueError("size")
   rec.update(body_bytes=len(b),body_sha256=p.digest(b))
   h=b.decode(r.headers.get_content_charset() or "utf-8")
   return h,rec
 except Exception as e:rec["error_type"]=type(e).__name__;return "",rec
 finally:rec["completed_at_jst"]=p.now()
class Links(HTMLParser):
 def __init__(self):super().__init__();self.links=set()
 def handle_starttag(self,tag,attrs):
  if tag=="a":
   h=dict(attrs).get("href","")
   u=urllib.parse.urlsplit(urllib.parse.urljoin(BASE,h))
   if u.scheme=="https" and u.netloc=="keirin.kdreams.jp":self.links.add(u.path)
def links(h):
 q=Links();q.feed(h);return q.links
def roster(rows,car,reg):
 if not isinstance(rows,list):return None
 a=[(clean(x.get(car)),clean(x.get(reg))) for x in rows]
 if len(a) not in (7,9) or len({c for c,r in a})!=len(a) or len({r for c,r in a})!=len(a):return None
 if {c for c,r in a}!={str(i) for i in range(1,len(a)+1)} or not all(re.fullmatch(r"\d{6}",r) for c,r in a):return None
 return sorted(a)
def venue_task(v,cal_links):
 code=clean(v.get("naibuKeirinCd"));name=clean(v.get("keirinName") or v.get("keirinJyoName") or v.get("keirinjoName") or v.get("keirinNm"))
 enc=clean(v.get("touhyouLivePara"));out={"code":code,"name":name,"races":[],"receipts":[]}
 if not enc:out["error"]="missing venue parameter";return out
 idx,ir=p.official_read(url(enc,"JSJ001"),"JSJ001_VENUE");out["receipts"].append(ir)
 races=(idx or {}).get("C0201data",{}).get("C0201race",[])
 if not isinstance(races,list) or not races:out["error"]="missing race list";return out
 out["expected_races"]=len(races)
 # Calendar links are authoritative only as discovery; verify each target page identity.
 pattern=re.compile(r"^/([a-z0-9_-]+)/(racecard|racedetail|raceresult)/("+re.escape(code)+r"\d{12,14})/?$")
 matched=[(x,pattern.fullmatch(x)) for x in sorted(cal_links) if pattern.fullmatch(x)]
 roots={(m.group(1),m.group(3)[:14]) for x,m in matched}
 out["calendar_roots"]=sorted(roots)
 # A meeting's date code is opening date + (meeting day-1); verify actual R page identity independently.
 from datetime import datetime,timedelta
 def matches_day(root):
  try:
   prefix=root[1]
   n=int(prefix[10:12])
   return 1<=n<=7 and (datetime.strptime(prefix[2:10],"%Y%m%d")+timedelta(days=n-1)).strftime("%Y%m%d")==DAY
  except (ValueError,IndexError):return False
 roots={r for r in roots if matches_day(r)}
 out["date_filtered_roots"]=sorted(roots)
 # name from pinned feed, not inferred from code if absent
 vn=FEED_NAMES.get(code,"").replace("競輪場","")
 out["name"]=vn or name
 for pos,r in enumerate(races,1):
  raw=clean(r.get("raceNo") or r.get("raceNum"));rn=int(raw) if raw.isdigit() else pos
  row={"race":rn,"ordinal_fallback":not raw.isdigit(),"admitted":False,"receipts":[],"official_status":"HOLD","kdreams_status":"HOLD","official_race_end_flag":r.get("flgRaceEnd")}
  out["races"].append(row)
  try:
   epar=clean(r.get("encParaR"))
   if not epar:raise ValueError("missing race parameter")
   e,er=p.official_read(url(epar,"JSJ006"),"JSJ006_ENTRY");row["receipts"].append(er)
   d,dr=p.official_read(url(epar,"JSJ001"),"JSJ001_RACE");row["receipts"].append(dr)
   h=(d or {}).get("C0201data",{});dt=h.get("C0201racedtl",{})
   identity=day(h.get("selKaisai"))==DAY and clean(h.get("selKjyoCd"))==code and clean(h.get("selRaceNo")).lstrip("0")==str(rn) and clean((e or {}).get("bKeirinjyoCd"))==code
   ep=roster((e or {}).get("sensyuTypeInfo"),"syaban","sensyuRegistNo");dp=roster(dt.get("C0201sensyu"),"carNum","numPlayer")
   scores=[]
   for x in (e or {}).get("sensyuTypeInfo",[]):
    try:
     s=float(clean(x.get("heikinTokuten")))
     if math.isfinite(s) and 40<=s<=130:scores.append(s)
    except (ValueError,TypeError):pass
   row.update(entry_row_count=len((e or {}).get("sensyuTypeInfo",[])),detail_row_count=len(dt.get("C0201sensyu",[])),identity_match=identity,roster_count=len(ep) if ep else None,roster_match=bool(ep and dp and ep==dp),valid_score_count=len(scores),official_start=clean(dt.get("aftStartTime") or r.get("hassouYotei") or r.get("stTime")),official_deadline=clean(dt.get("aftBetTime") or r.get("dentoShimekiri") or r.get("denTime")))
   if identity and ep and ep==dp and len(scores)==len(ep):row["official_status"]="STRUCTURAL_MATCH_ONLY"
  except Exception as ex:row["official_error"]=type(ex).__name__
  if len(roots)==1 and vn:
   slug,prefix=next(iter(roots)); kurl=BASE+"/"+slug+"/racedetail/"+prefix+f"{rn:02d}/"
   h,kr=get_html(kurl);row["receipts"].append(kr)
   if h:
    k=p.scoped_clock(h,(vn,str(rn),code));row.update(kdreams_status=k["status"],kdreams_start=k.get("scheduled"),kdreams_deadline=k.get("deadline"),kdreams_identity=k["identity_label_match"])
    row["schedule_match"]=bool(k.get("scheduled") and k["scheduled"]==row.get("official_start"))
    row["deadline_same"]=bool(k.get("deadline") and k["deadline"]==row.get("official_deadline"))
    row["selected_cutoff_candidate"]=k.get("deadline") if k["status"]=="DISPLAY_LABELS_ONLY" else None
  time.sleep(.15)
 return out
if __name__=="__main__":
 if not __debug__:raise RuntimeError("no optimized execution")
 p.test();p.scoped_test()
 feed=json.loads(Path("public/data/races/keirin-jp-entries.generated.json").read_text())
 FEED_NAMES={str(v["venueCode"]):v["venueName"] for v in feed.get("venues",[])} if feed.get("date")=="2026-12-10" else {}
 html,cr=get_html(BASE+"/kaisai/2026/12/10/");cl=links(html)
 listing,lr=p.official_read(p.TARGETS[-1][1],"JSJ048")
 vs=[v for v in (listing or {}).get("RaceList",[]) if day(v.get("kaisaiDate") or v.get("selKaisai") or v.get("kaisaiDateDisp") or v.get("kaisaiBi"))==DAY]
 with ThreadPoolExecutor(max_workers=3) as ex:out=list(ex.map(lambda v:venue_task(v,cl),vs))
 rows=[r for v in out for r in v["races"]]
 summary={"official_venues":len(vs),"distinct_venue_codes":len({v["code"] for v in out}),"listed_races":len(rows),"unique_race_keys":len({(v["code"],r["race"]) for v in out for r in v["races"]}),"official_structure_pass":sum(r["official_status"]=="STRUCTURAL_MATCH_ONLY" for r in rows),"kdreams_clock_pass":sum(r["kdreams_status"]=="DISPLAY_LABELS_ONLY" for r in rows),"schedule_match":sum(r.get("schedule_match",False) for r in rows),"both_deadline_differ":sum(bool(r.get("kdreams_deadline") and r.get("official_deadline") and not r.get("deadline_same")) for r in rows),"roster_7":sum(r.get("roster_count")==7 for r in rows),"roster_9":sum(r.get("roster_count")==9 for r in rows),"matched_rider_rows":sum(r.get("roster_count") or 0 for r in rows if r.get("roster_match")),"valid_scores":sum(r.get("valid_score_count",0) for r in rows),"venue_errors":sum("error" in v for v in out)}
 obj={"scope":"DRY_RUN_ONLY","real_forward_r":0,"raw_retained":False,"seal":False,"day":DAY,"calendar_receipt":cr,"official_listing_receipt":lr,"calendar_link_count":len(cl),"summary":summary,"venues":out}
 b=(json.dumps(obj,ensure_ascii=False,sort_keys=True,indent=2)+"\n").encode()
 Path("step310-receipt.json").write_bytes(b)
 print("SUMMARY="+json.dumps(summary,ensure_ascii=False));print("VENUES="+json.dumps([{k:v for k,v in x.items() if k not in ("races","receipts")} for x in out],ensure_ascii=False));print("RECEIPT_SHA256="+p.digest(b))
