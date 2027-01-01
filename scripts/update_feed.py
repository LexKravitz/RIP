#!/usr/bin/env python3
"""Fetch only allowlisted public RSS/Atom feeds; never fetch full articles."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
import hashlib, html, json, re, sys
from threading import BoundedSemaphore
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode, urljoin
from urllib.request import Request, urlopen
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
MAX_BYTES = 4 * 1024 * 1024
MAX_AGE_DAYS = 30
MAX_ITEMS = 4500
MIN_ITEMS_PER_FEED = 40
TRACKERS = {"fbclid", "gclid", "dclid", "mc_cid", "mc_eid", "cmp", "cmpid", "ref", "referrer", "source", "ocid", "igshid", "mkt_tok", "npr_creators", "npr_creatorsid", "npr_story", "sc", "sfmc_id"}
PAID = re.compile(r"\b(subscribers?[- ]only|members[- ]only|premium content|paywalled|subscription required|paid subscribers|exclusive to subscribers)\b", re.I)
PAID_PATH = re.compile(r"/(?:subscribe|membership|premium|members-only|subscriber-only)(?:/|$)", re.I)
TOPIC_TERMS = {
    "Neuroscience": r"\b(neuroscien\w*|neurons?\b|brain\b|dopamin\w*|neural circuits?|synap\w*|striat\w*|basal ganglia|cognition|neurobiology|photometry)\b",
    "AI": r"\b(artificial intelligence|machine learning|large language models?|llms?|generative ai|ai\b|openai|chatgpt|claude|gemini|deep learning|neural networks?)\b",
    "DIY": r"\b(arduino|raspberry pi|esp32|3d print\w*|microcontroller|electronics|solder\w*|robotics|maker\b|diy\b|open[- ]source hardware)\b",
    "Privacy": r"\b(privacy|surveillance|tracking|data breach|data brokers?|encryption|digital rights)\b",
    "St. Louis": r"\b(st\.? louis|saint louis|missouri|washington university|washu|metro east)\b",
    "Science": r"\b(researchers?|scientists?|research study|research team|scientific|genet\w*|astronom\w*|neuroscien\w*|nih\b)\b",
}

class Plain(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.skip = 0
    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style"}: self.skip += 1
        elif tag in {"p","br","div","li","blockquote"}: self.parts.append(" ")
    def handle_endtag(self, tag):
        if tag in {"script", "style"}: self.skip = max(0, self.skip-1)
        elif tag in {"p","div","li","blockquote"}: self.parts.append(" ")
    def handle_data(self, data):
        if not self.skip: self.parts.append(data)

def plain(text):
    p = Plain()
    try:
        p.feed(html.unescape(text or ""))
        return re.sub(r"\s+", " ", "".join(p.parts)).strip()
    except (ValueError, TypeError):
        return ""

def excerpt(text, limit=180):
    text = plain(text)
    text = re.sub(r"\s*(?:Continue reading|Read more|The post .*? appeared first on .*)\s*\.?$", "", text, flags=re.I)
    if len(text) <= limit: return text
    return text[:limit].rsplit(" ",1)[0].rstrip(" ,;:") + "…"

def clean_url(raw, hosts, base):
    try:
        u = urlsplit(urljoin(base, (raw or "").strip()))
        host = (u.hostname or "").lower().rstrip(".")
        if u.scheme not in {"http","https"} or u.username or u.password or u.port not in (None,80,443): return None
        if not any(host == h or host.endswith("." + h) for h in hosts): return None
        if not u.path or u.path == "/" or PAID_PATH.search(u.path): return None
        pairs = [(k,v) for k,v in parse_qsl(u.query,keep_blank_values=True) if not (k.lower().startswith(("utm_", "pk_", "mtm_")) or k.lower() in TRACKERS)]
        return urlunsplit(("https", host, u.path, urlencode(pairs), ""))
    except (ValueError, TypeError):
        return None

def local(tag): return tag.rsplit("}", 1)[-1].lower()
def nodes(elem, *names):
    want = set(names)
    return [ch for ch in elem if local(ch.tag) in want]
def value(elem, *names):
    for n in nodes(elem,*names):
        if n.text and n.text.strip(): return n.text.strip()
        if len(n): return "".join(n.itertext()).strip()
    return ""

def timestamp(raw):
    if not raw: return None
    try: date = parsedate_to_datetime(raw)
    except (ValueError, TypeError, OverflowError):
        try: date = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        except (ValueError, TypeError): return None
    if date.tzinfo is None: date = date.replace(tzinfo=timezone.utc)
    return date.astimezone(timezone.utc)

def iso(dt): return dt.isoformat(timespec="seconds").replace("+00:00","Z")

def parse_feed(data, source, now):
    if len(data) > MAX_BYTES: raise ValueError("Feed exceeds size limit")
    if b"<!ENTITY" in data.upper() or b"<!DOCTYPE" in data.upper(): raise ValueError("Unsupported XML declaration")
    root = ET.fromstring(data)
    items = [el for el in root.iter() if local(el.tag) in {"item", "entry"}]
    if local(root.tag) not in {"rss","rdf","feed"}: raise ValueError("Not an RSS/Atom feed")
    output = []
    for item in items[:100]:
        title = plain(value(item, "title"))
        summary_raw = value(item, "description", "summary")
        # Never store full content. Only publisher-provided description/summary.
        summary = excerpt(summary_raw)
        if not title or len(title) < 6 or PAID.search(title + " " + plain(summary_raw)): continue
        if re.search(r"^(sponsored|advertisement|paid post|partner content)[:\s]",title,re.I): continue
        explicit_free = value(item, "isaccessibleforfree")
        if explicit_free.strip().lower() in {"false","0","no"}: continue
        url = None
        for link in nodes(item,"link"):
            if link.attrib.get("rel", "alternate") not in {"alternate",""}: continue
            u = clean_url(link.attrib.get("href") or link.text, source["hosts"], source["feed"])
            if u: url = u; break
        if not url: continue
        date = timestamp(value(item,"pubdate","published","date","updated"))
        # Undated articles are excluded so the reader never invents publication times.
        if not date or date < now - timedelta(days=MAX_AGE_DAYS) or date > now + timedelta(days=1): continue
        topics = set(source["topics"])
        for topic, pattern in TOPIC_TERMS.items():
            if re.search(pattern, title + " " + summary, re.I): topics.add(topic)
        # Match public feed categories and the curated source's subject labels
        # on-device, without sending personal keywords or storing full text.
        tags = [*source.get("searchTags", []), *[plain(n.attrib.get("term") or n.text or "") for n in nodes(item,"category")]]
        tags = list(dict.fromkeys(t.strip()[:120] for t in tags if t.strip()))[:40]
        # IDs collapse duplicate URLs across sections. URL-based bookmarks stay stable.
        output.append({"id":hashlib.sha256(url.encode()).hexdigest()[:24],"title":title[:240],"url":url,"summary":summary,
            "source":source["name"],"feedId":source["id"],"publishedAt":iso(date),"topics":sorted(topics),"searchTags":tags,"excerptOnly":source.get("excerptOnly",False)})
    return output

def fetch(source, now):
    req = Request(source["feed"], headers={"User-Agent":"NewsReader/1.0 (personal RSS reader; headlines only)","Accept":"application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.1"})
    with urlopen(req, timeout=18) as res:
        data = res.read(MAX_BYTES+1)
    return parse_feed(data, source, now)

def merge_articles(prior, current, valid_sources, now):
    merged = {}
    for item in [*prior,*current]:
        if item.get("feedId") not in valid_sources: continue
        date = timestamp(item.get("publishedAt"))
        if not date or date < now-timedelta(days=MAX_AGE_DAYS) or date > now+timedelta(days=1): continue
        if not clean_url(item.get("url"),valid_sources[item["feedId"]]["hosts"],valid_sources[item["feedId"]]["feed"]): continue
        # A source can change preview support while its headlines remain in
        # the prior snapshot. Use today's public source configuration.
        item={**item,"excerptOnly":bool(valid_sources[item["feedId"]].get("excerptOnly",False))}
        if item["id"] in merged:
            item = {**item,"topics":sorted(set(item["topics"]) | set(merged[item["id"]]["topics"])),"searchTags":list(dict.fromkeys([*item.get("searchTags",[]),*merged[item["id"]].get("searchTags",[])]))[:40]}
        merged[item["id"]] = item
    ordered = sorted(merged.values(), key=lambda a:a["publishedAt"], reverse=True)
    # Preserve coverage from quieter specialist feeds rather than letting
    # high-volume general publishers crowd them out of the shared index.
    reserved = {}
    counts = {}
    for item in ordered:
        feed = item["feedId"]
        if counts.get(feed,0) < MIN_ITEMS_PER_FEED and len(reserved)<MAX_ITEMS:
            reserved[item["id"]] = item
            counts[feed] = counts.get(feed,0)+1
    for item in ordered:
        if len(reserved)>=MAX_ITEMS: break
        reserved[item["id"]] = item
    return sorted(reserved.values(), key=lambda a:a["publishedAt"], reverse=True)

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--output",type=Path,default=ROOT/"site/feed.json")
    ap.add_argument("--cache",type=Path,default=ROOT/".feed-cache/feed.json")
    args=ap.parse_args()
    sources=json.loads((ROOT/"sources.json").read_text())
    now=datetime.now(timezone.utc)
    try: prior=json.loads(args.cache.read_text())
    except (OSError,ValueError): prior={}
    all_items=[]; stats={}
    # A fixed, shared fetch schedule, never one query or request per reader.
    # Interleave publishers and cap concurrent requests to the same host.
    groups={}
    for source in sources: groups.setdefault(source["hosts"][0],[]).append(source)
    limits={host:BoundedSemaphore(2) for host in groups}
    order=[]
    while any(groups.values()):
        for group in groups.values():
            if group: order.append(group.pop(0))
    def limited_fetch(source):
        with limits[source["hosts"][0]]:
            return fetch(source,now)
    with ThreadPoolExecutor(max_workers=8) as pool:
        futures={pool.submit(limited_fetch,s):s for s in order}
        for future in as_completed(futures):
            s=futures[future]
            try:
                items=future.result()
                all_items.extend(items)
                stats[s["id"]]={"status":"ok","count":len(items),"lastSuccess":iso(now)}
                print(f'{s["id"]}: {len(items)} items')
            except Exception as exc:
                # Error strings are sanitized and never include page content.
                stats[s["id"]]={"status":"unavailable","count":0,"lastSuccess":(prior.get("feeds",{}).get(s["id"],{}).get("lastSuccess"))}
                print(f'{s["id"]}: failed ({type(exc).__name__}: {str(exc)[:140]})',file=sys.stderr)
    valid={s["id"]:s for s in sources}
    items=merge_articles(prior.get("articles",[]),all_items,valid,now)
    snapshot={"schemaVersion":1,"generatedAt":iso(now),"feeds":stats,"sources":[{**s,"status":stats.get(s["id"],{}).get("status")} for s in sources],"articles":items}
    for path in (args.output,args.cache):
        path.parent.mkdir(parents=True,exist_ok=True)
        temp=path.with_suffix(".tmp")
        temp.write_text(json.dumps(snapshot,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8")
        temp.replace(path)
    print(f"{len(items)} unique recent items; {sum(v['status']=='ok' for v in stats.values())}/{len(stats)} feeds reachable.")
if __name__ == "__main__":
    main()
