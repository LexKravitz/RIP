#!/usr/bin/env python3
"""Build a bounded, open-access scholarly index from Europe PMC.

Requests are fixed collection queries made by the scheduled job. The user's
search, theme selections, and reading decisions never leave the browser.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone, timedelta
import hashlib, json, re, sys
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from update_feed import plain, excerpt, iso

ROOT=Path(__file__).resolve().parents[1]
ENDPOINT="https://www.ebi.ac.uk/europepmc/webservices/rest/search"
MICE="TITLE_ABS:(mouse OR mice OR murine)"
DOP="TITLE_ABS:(dopamine OR dopaminergic OR D1R OR D2R)"
BG='TITLE_ABS:("basal ganglia" OR striatum OR striatal OR "nucleus accumbens" OR "ventral pallidum" OR "globus pallidus" OR nigrostriatal)'
FOOD='TITLE_ABS:(feeding OR obesity OR "food intake" OR "food reward" OR appetite OR "high-fat diet" OR overeating)'
NEURAL='TITLE_ABS:(brain OR neural OR neuronal OR neurons OR circuits OR dopamine OR hypothalamus OR striatum OR accumbens OR pallidum)'
THEME_PATTERNS={
  "Dopamine":r"\b(dopamin\w*|d[12]r\b|d[12] receptor|nigrostriatal|mesolimbic)\b",
  "Basal ganglia":r"\b(basal ganglia|striat\w*|accumbens|pallid\w*|nigrostriatal|substantia nigra)\b",
  "Feeding & obesity":r"\b(feeding|obesity|obese|food intake|food reward|appetite|high[- ]fat diet|overeating|overweight|adiposity|satiety|hunger)\b",
  "Mouse studies":r"\b(mouse|mice|murine)\b",
}
MAX_PAPERS=2500
INDEX_VERSION=2
STOP=set("the and a an for in to from with of or as are is was were be by at on this that these those it its their they we our has have had using used use results showed shown study studies present however may can which between both than more such not also during after before data found".split())
def terms(text):
    # Alphabetical distinct terms retain search coverage without mirroring
    # entire copyrighted abstracts. Metadata and a short excerpt are displayed.
    return sorted({t for t in re.findall(r"[\w]+(?:[-'][\w]+)*",text.casefold()) if len(t)>1 and t not in STOP})[:320]

def queries(now):
    start=f"{now.year-4}-01-01"
    end=now.date().isoformat()
    recent=f"FIRST_PDATE:[{start} TO {end}]"
    base="OPEN_ACCESS:Y AND IN_EPMC:Y"
    combo=f"({DOP} OR {BG}) AND {FOOD} AND {MICE}"
    return [
      ("neural-dopamine",f"{DOP} AND {BG} AND {MICE} AND {recent} AND {base}","FIRST_PDATE_D desc",230),
      ("basal-ganglia",f"{BG} AND {MICE} AND {recent} AND {base}","FIRST_PDATE_D desc",230),
      ("feeding-obesity",f"{FOOD} AND {NEURAL} AND {MICE} AND {recent} AND {base}","FIRST_PDATE_D desc",260),
      ("intersection-recent",f"{combo} AND {recent} AND {base}","FIRST_PDATE_D desc",230),
      ("intersection-classic",f"{combo} AND FIRST_PDATE:[1900-01-01 TO {end}] AND {base}","CITED desc",200),
      # Shared, broad samples make custom interests useful beyond the starter set.
      *[(name,f"TITLE_ABS:({expression}) AND {recent} AND {base}","FIRST_PDATE_D desc",120)
        for name,expression in [
          ("general-neuroscience","neuroscience OR brain OR neuronal OR neurodegeneration OR cognition"),
          ("genetics-cell-biology","genomics OR genetics OR transcriptomics OR epigenetics OR cellular"),
          ("medicine-public-health","clinical OR epidemiology OR public health OR therapeutics"),
          ("ecology-climate","ecology OR biodiversity OR climate OR conservation"),
          ("psychology-behavior","psychology OR behaviour OR behavior OR mental health"),
          ("computing-engineering","machine learning OR artificial intelligence OR robotics OR engineering"),
          ("chemistry-materials","chemistry OR polymers OR materials OR nanotechnology"),
          ("physics-earth-science","physics OR geophysics OR astronomy OR planetary science"),
        ]],
    ]

def parse_record(record):
    # Only a direct open-access PMC full-text copy is accepted.
    pmcid=str(record.get("pmcid") or "").upper()
    if record.get("isOpenAccess")!="Y" or record.get("inEPMC")!="Y" or not re.fullmatch(r"PMC\d+",pmcid):
        return None
    title=plain(record.get("title",""))
    if len(title)<6: return None
    abs_text=plain(record.get("abstractText",""))
    authors=plain(record.get("authorString",""))
    journal=plain((record.get("journalInfo") or {}).get("journal",{}).get("title") or record.get("journalTitle") or "Europe PMC")
    date=str(record.get("firstPublicationDate") or record.get("pubYear") or "")
    if not re.fullmatch(r"\d{4}(?:-\d{2}-\d{2})?",str(date or "")): return None
    if len(date)==4: date+="-01-01"
    doi=str(record.get("doi") or "")[:200]
    text=title+" "+abs_text
    themes=[theme for theme,pattern in THEME_PATTERNS.items() if re.search(pattern,text,re.I)]
    # Search accepts English title/author/journal words and unordered abstract terms.
    count=record.get("citedByCount")
    return {"id":"paper-"+pmcid.lower(),"pmcid":pmcid,"title":title[:450],
        "authors":authors[:500],"journal":journal[:160],"publishedAt":date,
        "doi":doi,"url":f"https://pmc.ncbi.nlm.nih.gov/articles/{pmcid}/",
        "summary":excerpt(abs_text,280),"terms":terms(text+" "+authors+" "+journal),
        "themes":themes,"citedBy":count if isinstance(count,int) and count>=0 else None,
        "publicationTypes":(record.get("pubTypeList") or {}).get("pubType",[])[:8]}

def collect(query):
    name,expression,sort,limit=query
    cursor="*";papers=[];hit_count=None;pages=0
    while len(papers)<limit and pages<4:
        pages+=1
        params={"query":expression,"format":"json","resultType":"core","pageSize":min(100,limit-len(papers)),"cursorMark":cursor,"sort":sort}
        req=Request(ENDPOINT+"?"+urlencode(params),headers={"User-Agent":"NewsReader/1.1 (fixed public literature collection)","Accept":"application/json"})
        with urlopen(req,timeout=30) as res:
            raw=res.read(20*1024*1024+1)
        if len(raw)>20*1024*1024: raise ValueError("Response exceeds size limit")
        payload=json.loads(raw);hit_count=payload.get("hitCount")
        records=payload.get("resultList",{}).get("result",[])
        if not records:break
        for record in records:
            paper=parse_record(record)
            if paper:papers.append(paper)
        next_cursor=payload.get("nextCursorMark")
        if not next_cursor or next_cursor==cursor or len(records)<params["pageSize"]: break
        cursor=next_cursor
        # Hard bound per query, even if many returned results have no full-text copy.
        if len(papers)==0 or len(papers)>=limit:break
    print(f"{name}: {len(papers)} accessible papers ({hit_count} matching records)",flush=True)
    return name,papers

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--output",type=Path,default=ROOT/"site/research.json")
    ap.add_argument("--cache",type=Path,default=ROOT/".feed-cache/research.json")
    ap.add_argument("--force",action="store_true")
    args=ap.parse_args()
    now=datetime.now(timezone.utc);prior={}
    try:prior=json.loads(args.cache.read_text())
    except (OSError,ValueError):pass
    try: fresh=now-datetime.fromisoformat(prior.get("generatedAt","").replace("Z","+00:00"))<timedelta(hours=20)
    except (ValueError,TypeError):fresh=False
    if fresh and not args.force and prior.get("indexVersion")==INDEX_VERSION and prior.get("papers") and all(v.get("status")=="ok" for v in prior.get("queryStatus",{}).values()):
        args.output.parent.mkdir(parents=True,exist_ok=True);args.output.write_text(json.dumps(prior,ensure_ascii=False,separators=(",",":"))+"\n")
        print("Using recent scholarly index.");return
    status={};papers={}
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures={pool.submit(collect,q):q[0] for q in queries(now)}
        for future in as_completed(futures):
            name=futures[future]
            try:
                key,result=future.result();status[key]={"status":"ok","count":len(result)}
                for p in result:papers[p["id"]]=p
            except Exception as exc:
                status[name]={"status":"unavailable","count":0}
                print(f"{name}: failed ({type(exc).__name__}: {str(exc)[:120]})",file=sys.stderr)
    ok=sum(s["status"]=="ok" for s in status.values())
    if ok<len(status):
        for p in prior.get("papers",[]):
            if p.get("id") and p.get("pmcid") and p["id"] not in papers:papers[p["id"]]=p
    snapshot={"schemaVersion":1,"indexVersion":INDEX_VERSION,"generatedAt":iso(now) if ok else prior.get("generatedAt"),
      "queryStatus":status,"papers":sorted(papers.values(),key=lambda p:p["publishedAt"],reverse=True)[:MAX_PAPERS]}
    for path in (args.output,args.cache):
        path.parent.mkdir(parents=True,exist_ok=True);temp=path.with_suffix(".tmp");temp.write_text(json.dumps(snapshot,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8");temp.replace(path)
    print(f"{len(snapshot['papers'])} distinct open-access papers indexed; {ok}/{len(status)} collections succeeded.")
if __name__=="__main__": main()
