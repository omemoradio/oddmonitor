#!/usr/bin/env python3
"""Fetch odd-news RSS feeds and write data/news.json for OddMonitor.

Standard library only, so the GitHub Action needs no installs.
Keeps an archive: new items are merged with what is already in news.json.
"""
import hashlib
import html
import json
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "news.json"
MAX_ITEMS = 200

FEEDS = [
    ("UPI", "https://rss.upi.com/news/odd_news.rss"),
    ("SKY", "https://feeds.skynews.com/feeds/rss/strange.xml"),
    ("HUFFPOST", "https://www.huffpost.com/section/weird-news/feed"),
    ("METRO", "https://metro.co.uk/news/weird/feed/"),
    ("NY POST", "https://nypost.com/tag/weird-but-true/feed/"),
    ("MIRROR", "https://www.mirror.co.uk/news/weird-news/?service=rss"),
]

CATEGORIES = [
    ("records", r"world record|guinness world|record-breaking|breaks? (?:a |the )?record|sets? (?:a |the )?record|longest|largest|fastest|tallest|most ever"),
    ("lottery", r"lottery|jackpot|scratch-off|powerball|mega millions|lotto|raffle"),
    ("animals", r"\b(?:dog|cat|kitten|puppy|bear|raccoon|alligator|crocodile|snake|python|lizard|monkey|goose|geese|duck|cow|calf|bull|horse|goat|sheep|pig|deer|moose|owl|eagle|parrot|bird|shark|whale|seal|octopus|squirrel|bat|fox|wolf|kangaroo|emu|llama|alpaca|tortoise|turtle|frog|rat|mouse|bees?|wasp|spider|animal|zoo|pet)s?\b"),
    ("good", r"\bhero\b|returned|rescued|rescue|donat|kindness|good samaritan|reunited|apolog"),
    ("finds", r"\bfound\b|discover|unearth|bottle|ancient|auction|treasure|hidden|time capsule|artifact|fossil|meteorite|shipwreck"),
]

BOOST = r"bizarre|strange|mysterious|weird|unusual|baffl|giant|escaped|on the loose|stuck|upside down|haunted|ufo|alien|ghost|naked|accidentally|world record|centur|year-old"

PLACES = [
    "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "Florida",
    "Georgia", "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine",
    "Maryland", "Massachusetts", "Michigan", "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska",
    "Nevada", "New Hampshire", "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio",
    "Oklahoma", "Oregon", "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas",
    "Utah", "Vermont", "Virginia", "Washington", "West Virginia", "Wisconsin", "Wyoming",
    "Ontario", "Quebec", "British Columbia", "Alberta", "Canada", "England", "Scotland", "Wales", "Ireland",
    "Britain", "U.K.", "London", "France", "Germany", "Italy", "Spain", "Portugal", "Netherlands", "Belgium",
    "Sweden", "Norway", "Denmark", "Finland", "Poland", "Russia", "Ukraine", "Turkey", "Greece", "Japan",
    "China", "India", "Thailand", "Vietnam", "Indonesia", "Philippines", "Australia", "Queensland",
    "New Zealand", "Brazil", "Mexico", "Argentina", "Chile", "Peru", "Colombia", "South Africa", "Kenya",
    "Nigeria", "Egypt", "UAE", "United Arab Emirates", "Dubai", "Israel", "Iceland", "Switzerland", "Austria",
]
PLACE_ALIASES = {"N.C.": "North Carolina", "N.Y.": "New York", "Calif.": "California", "Fla.": "Florida",
                 "U.K.": "Britain", "United Arab Emirates": "UAE", "Dubai": "UAE"}

UA = "Mozilla/5.0 (compatible; OddMonitorBot/1.0; +https://github.com/omemoradio/oddmonitor)"


def clean(text, limit=None):
    text = html.unescape(re.sub(r"<[^>]+>", " ", text or ""))
    text = re.sub(r"\s+", " ", text).strip()
    if limit and len(text) > limit:
        text = text[: limit - 1].rsplit(" ", 1)[0] + "…"
    return text


def parse_date(value):
    if not value:
        return None
    try:
        d = parsedate_to_datetime(value)
    except (TypeError, ValueError):
        try:
            d = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=timezone.utc)
    return d.astimezone(timezone.utc)


def classify(text):
    low = text.lower()
    for cat, pattern in CATEGORIES:
        if re.search(pattern, low):
            return cat
    return "odd"


def score(text, key):
    low = text.lower()
    s = 6.2 + 0.6 * len(re.findall(BOOST, low))
    s += int(hashlib.md5(key.encode()).hexdigest()[:2], 16) / 255 * 2.2  # stable jitter per story
    return round(min(s, 9.8), 1)


def find_place(text):
    for alias, name in PLACE_ALIASES.items():
        if alias in text:
            return name
    for p in PLACES:
        if re.search(r"\b" + re.escape(p) + r"\b", text):
            return p
    return ""


def fetch(name, url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/rss+xml, application/xml, text/xml"})
    with urllib.request.urlopen(req, timeout=20) as r:
        root = ET.fromstring(r.read())
    items = []
    atom = "{http://www.w3.org/2005/Atom}"
    nodes = root.findall(".//item") or root.findall(f".//{atom}entry")
    for n in nodes:
        title = clean(n.findtext("title") or n.findtext(f"{atom}title"))
        link = (n.findtext("link") or "").strip()
        if not link:
            el = n.find(f"{atom}link")
            link = el.get("href", "") if el is not None else ""
        desc = clean(n.findtext("description") or n.findtext(f"{atom}summary"), 220)
        pub = parse_date(n.findtext("pubDate") or n.findtext(f"{atom}updated") or n.findtext(f"{atom}published"))
        if not title or not link:
            continue
        text = f"{title} {desc}"
        key = link.split("?")[0]
        items.append({
            "id": hashlib.sha1(key.encode()).hexdigest()[:12],
            "title": title,
            "summary": desc,
            "link": link,
            "source": name,
            "published": (pub or datetime.now(timezone.utc)).isoformat(timespec="seconds"),
            "cat": classify(text),
            "score": score(text, key),
            "place": find_place(text),
        })
    return items


def main():
    old = {"items": []}
    if OUT.exists():
        try:
            old = json.loads(OUT.read_text())
        except json.JSONDecodeError:
            pass
    by_id = {i["id"]: i for i in old.get("items", []) if not i.get("seed")}
    feeds = []
    for name, url in FEEDS:
        try:
            got = fetch(name, url)
            for it in got:
                by_id.setdefault(it["id"], it)
            feeds.append({"name": name, "ok": len(got) > 0, "count": len(got)})
            print(f"{name}: {len(got)} items")
        except Exception as e:  # one bad feed must not stop the rest
            feeds.append({"name": name, "ok": False, "count": 0})
            print(f"{name}: FAILED {e}", file=sys.stderr)
    if not any(f["ok"] for f in feeds):
        print("All feeds failed; keeping the existing file.", file=sys.stderr)
        return
    # drop near-duplicate titles across sources
    seen, items = set(), []
    for it in sorted(by_id.values(), key=lambda i: i["published"], reverse=True):
        k = re.sub(r"[^a-z0-9]", "", it["title"].lower())[:60]
        if k in seen:
            continue
        seen.add(k)
        items.append(it)
    out = {"updated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "feeds": feeds, "items": items[:MAX_ITEMS]}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1))
    print(f"Wrote {len(out['items'])} items")


if __name__ == "__main__":
    main()
