CERT="-----BEGIN CERTIFICATE-----\nMIIEQzCCAqugAwIBAgIUUEl0lOwlVvB6v6JZDmhuL6pT+WMwDQYJKoZIhvcNAQEL\nBQAwMTEvMC0GA1UEAwwmSU5ERVgwOCBTVEVQMy0xMSBvbmUtdGltZSB0cmFuc3Bv\ncnQgUUEwHhcNMjYxMjEwMDExNjIwWhcNMjYxMjExMDExNjIwWjAxMS8wLQYDVQQD\nDCZJTkRFWDA4IFNURVAzLTExIG9uZS10aW1lIHRyYW5zcG9ydCBRQTCCAaIwDQYJ\nKoZIhvcNAQEBBQADggGPADCCAYoCggGBAJeqdrh3wCFmgijRRJlqRc2tqZNpGli7\nYBPldpaky4YR7Uf0rQN5FTLTf+KF3S7LuSQUrOO4DE29fBbWdTxaOY7O1/K0OSjc\nb8YdMqitxre6JF3ieRUI4srEf7n+jr8exLZyLEYYOo0QIAtKL4SQMGrtbwx3m78T\nHQkb1fLtuLvw4KaeUWZMsv9TlOZoHXQdWS/OxdoYdt48KMIHYMrPQyvAGPQZP2VL\nno+/vYRYGw51IXLybcamEY9PHTuCjb3LYbMn0EByIuIjrYWSMoYgL/H/DjHjk6Jn\nCP5krOGqysGy+5bJXlcLDfEEce7HiWE6TysKCIFuxiykhudgzjeJyrpRTnLj/1GI\nt+VtjhnZvc4yPbe99aJigMHnmsY4yxM4+T7GrZ/G5B96+Gll1Zqlsx34qI5HYXmz\nwZoWsNF4FJA8ec32e5tHMLJ4vPQcaBZX7hepXeJo+8GkMJpDomz6ijdRU/dxSxuv\neLsFmNzN4rXX8/3ngH3YzLxIu+i6AcSyWQIDAQABo1MwUTAdBgNVHQ4EFgQUdvzz\nlKo/C/xZEBpzJcDV4/DxS+YwHwYDVR0jBBgwFoAUdvzzlKo/C/xZEBpzJcDV4/Dx\nS+YwDwYDVR0TAQH/BAUwAwEB/zANBgkqhkiG9w0BAQsFAAOCAYEATdqnKBtq+Zsq\nZKPSTfRafXJpD1LGv1MIDWT9sMjdbtupyhfii3zDmM6d5wEuXoW956WAhyLZsEWk\nrFzzXsq+HDDrAKBO6vU57lGDBhnsmjjmxBLACP9P5ogMmphiahDNR7DN0DQ8DMcZ\nybASXkuwPjy1PD93dgcuF2RbMre0mTuxO76dZoXymFqfT6vrYwAl5OJ6PFSiu5A9\neXIQjfRP1PUMPVlv0V+5JU43uCI1E7QRrNGfnzsfhmUFLVoO637vjKnbd4UJPna4\nlqLCjJ1r51x72C3QETLHpVIMtMolO3uGzw07aQXKkReMayyeyPNMcD8lm/M0mgka\nIqk3b1N8vLDzDgu5nQAuWfmeE+noTUE7zGhr6dvq8yvF0k0tvJY1DxPK27nz2/FR\ntmCUORidhMrbx9YxnzOLU+/VFbAlK625kvl0+AuH1PA7dsc3ivMlgLT2tVnqLbn0\nBX1JEtSQoqLmE5JMGqvVdOwmas/o7K0toSIYMh5RYi6wzj9j6NgA\n-----END CERTIFICATE-----\n"
"""Limited official-only private transport QA; no results evaluation, no admissions."""
import json,hashlib,urllib.request,urllib.parse,subprocess,tempfile,os,zipfile,io
from datetime import datetime,timezone,timedelta
from pathlib import Path
JST=timezone(timedelta(hours=9))
def now():return datetime.now(JST).isoformat(timespec="milliseconds")
def sha(b):return hashlib.sha256(b).hexdigest()
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*a,**k):return None
data={}; rec={}
def fetch(name,url):
 start=now()
 req=urllib.request.Request(url,headers={"User-Agent":"INDEX08 limited private archival QA (read-only)","Accept":"application/json"})
 with urllib.request.build_opener(NoRedirect()).open(req,timeout=20) as r:
  b=r.read(2_000_001)
  if r.status!=200 or len(b)>2_000_000:raise ValueError("transport")
  o=json.loads(b)
  if not isinstance(o,dict):raise ValueError("schema")
  data[name]=b;rec[name]={"sha256":sha(b),"bytes":len(b),"url":url,"http_status":r.status,"started_at_jst":start,"completed_at_jst":now(),"server_date":r.headers.get("Date")}
 return o
def clean(x):return str(x or "").strip()
def url(enc,k):return "https://keirin.jp/pc/json?"+urllib.parse.urlencode({"encp":enc,"type":k})
listing=fetch("JSJ048.json","https://keirin.jp/pc/json?kaisaibikbn=0&kanyusyaflg=false&shccp=0&dispid=PJ0326&type=JSJ048")
# Retain only one venue and one race, not a full crawl; no raw Kdreams.
vs=[v for v in listing.get("RaceList",[]) if clean(v.get("naibuKeirinCd"))=="31" and "".join(c for c in clean(v.get("kaisaiDate") or v.get("selKaisai") or v.get("kaisaiDateDisp") or v.get("kaisaiBi")) if c.isdigit())[:8]=="20261210"]
if len(vs)!=1:raise ValueError("venue")
idx=fetch("JSJ001_venue.json",url(vs[0]["touhyouLivePara"],"JSJ001"))
races=idx["C0201data"]["C0201race"]
rs=[r for i,r in enumerate(races,1) if int(clean(r.get("raceNo") or r.get("raceNum") or i))==10]
if len(rs)!=1:raise ValueError("race")
ep=rs[0]["encParaR"]
e=fetch("JSJ006_entry.json",url(ep,"JSJ006"))
d=fetch("JSJ001_race.json",url(ep,"JSJ001"))
h=d["C0201data"]
if clean(h.get("selKjyoCd"))!="31" or int(clean(h.get("selRaceNo")))!=10:raise ValueError("identity")
manifest={"scope":"SOURCE_TRANSPORT_ONLY","race_key":"2026-12-10|matsudo|10","files":rec,"admitted":False,"state_proven":False,"forecast_snapshot":None}
mb=(json.dumps(manifest,ensure_ascii=False,sort_keys=True,indent=2)+"\n").encode()
mem=io.BytesIO()
with zipfile.ZipFile(mem,"w",zipfile.ZIP_DEFLATED) as z:
 for n,b in data.items():z.writestr(n,b)
 z.writestr("MANIFEST.json",mb)
plain=mem.getvalue()
# OpenSSL CMS authenticated envelope; plaintext never written to workspace or uploaded.
with tempfile.TemporaryDirectory() as td:
 cert=Path(td)/"cert.pem";cert.write_text(CERT)
 encrypted=subprocess.run(["openssl","cms","-encrypt","-binary","-outform","DER","-aes-256-gcm","-recip",str(cert)],input=plain,stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True).stdout
out=Path("transport-out");out.mkdir(exist_ok=False)
(out/"official_sample.cms").write_bytes(encrypted)
receipt={"scope":"SOURCE_TRANSPORT_ONLY","race_key":manifest["race_key"],"source_count":len(rec),"http200":sum(x["http_status"]==200 for x in rec.values()),"manifest_sha256":sha(mb),"plaintext_zip_sha256":sha(plain),"ciphertext_sha256":sha(encrypted),"ciphertext_bytes":len(encrypted),"started_at_jst":min(x["started_at_jst"] for x in rec.values()),"completed_at_jst":max(x["completed_at_jst"] for x in rec.values()),"witness_emitted_at_jst":now(),"kdreams_raw_retained":False,"state_proven":False,"admitted":False}
(out/"receipt.json").write_text(json.dumps(receipt,sort_keys=True,indent=2)+"\n")
print("STEP311_WITNESS="+json.dumps(receipt,sort_keys=True))
