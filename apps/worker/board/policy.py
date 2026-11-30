"""Policy boxes (PS-18): Oman, USA, India, Australia, UAE, Singapore.

Design: docs/design/board.md. Source research: docs/design/research.md §3.

Government feeds mostly do not exist or do not answer: ATO returns 403, PIB's
RSS is unverified, WAM serves HTML. So each box is a small set of media and
broker feeds, filtered by a fixed keyword list rather than by a model: tax,
visa, residency, labour, trade, business rules. Only the headline, the source
and the link are kept — never the article body.

One fetcher per box, because the framework's cooldown is keyed on `SOURCE` and
a shared source name would make the boxes starve each other. `MIN_INTERVAL_
SECONDS` is six hours: policy news moves in days, and the job runs every
fifteen minutes.

A feed that fails is skipped and the others still fill the box; only when no
feed in a box answered does this raise, so the framework records `last_error`
and the tile keeps its last good headlines. If the feeds answer but not one
headline matches the keywords (a quiet day, or a general-news feed), the newest
five are shown unfiltered rather than an empty tile, marked in the payload.

No model call, and nothing here imports the brain, the profile or the
summariser: this text is untrusted internet copy.
"""
from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from html import unescape
from typing import Any

import httpx

from . import Item, register

#: Six hours, the owner's floor for FX and policy. News moves in days.
MIN_INTERVAL_SECONDS = 6 * 60 * 60

#: Feeds list more than the tile can show; this is the per-feed tail we keep.
MAX_ENTRIES_PER_FEED = 20

#: Bound on one box's batch after filtering (the framework caps at 50 anyway).
MAX_ITEMS_PER_BOX = 25

#: Shown when nothing matched the keywords: the box stays alive on a quiet day.
UNFILTERED_FALLBACK = 5

TIMEOUT_SECONDS = 12.0

#: A feed larger than this is refused. Real feeds here are well under 1 MB.
#: shortcut: the body is read before it is measured, so a hostile server could
#: still send a lot inside the 12 s timeout; stream and count if one ever does.
MAX_FEED_BYTES = 3_000_000

#: Python's XML parser expands nested entities without limit ("billion laughs"):
#: a 500-byte feed became a 1,000,000-character title in 0.02 s. An RSS or Atom
#: feed never needs to define an entity, so one that does is refused outright.
_ENTITY_DECL = re.compile(r"<!ENTITY", re.I)

#: Publisher names for the tile. The fetcher's own SOURCE names the box (and keys
#: the cooldown); each headline must name the publisher it actually came from, or
#: a Business Standard story would be labelled "Economic Times".
_PUBLISHERS = {
    "timesofoman.com": "Times of Oman",
    "federalregister.gov": "Federal Register",
    "economictimes.indiatimes.com": "Economic Times",
    "business-standard.com": "Business Standard",
    "zerodha.com": "Zerodha Z-Connect",
    "abc.net.au": "ABC News",
    "smh.com.au": "Sydney Morning Herald",
    "arabianbusiness.com": "Arabian Business",
    "straitstimes.com": "The Straits Times",
}
#: Arabian Business answers 403 to a bare bot string and 200 to this one; the
#: other seven feeds accept both. Checked live on 30/11.
_USER_AGENT = "Mozilla/5.0 (compatible; ProjectSunday/1.0)"

#: Feeds in the wild use prefixes they never declare (Times of Oman emits
#: `atom:link` with no `xmlns:atom`), which strict XML rejects outright, and
#: we only need the item's title, link and date. So declarations are dropped and
#: prefixes stripped before parsing rather than the whole feed being lost.
_XMLNS = re.compile(r'\sxmlns(?::[\w.-]+)?="[^"]*"')
_TAG_PREFIX = re.compile(r"<(/?)([A-Za-z_][\w.-]*):([A-Za-z_][\w.-]*)")
_ATTR_PREFIX = re.compile(r'(\s)([A-Za-z_][\w.-]*):([A-Za-z_][\w.-]*)(=")')

#: Deterministic policy filter. Whole words only: "taxi" must not match "tax".
#: Left out on purpose after a live run on 30/11: bare "business" (a business
#: publisher's own name matched), "bill" (Bill Gates), "law" and "rule" (law
#: enforcement, Rule Britannia). "laws" and "rules" stay, as does "rule change".
KEYWORDS = (
    "tax", "taxes", "taxation", "gst", "vat", "levy", "tariff", "tariffs",
    "visa", "visas", "residency", "resident", "immigration", "migrant",
    "migrants", "expat", "expatriate",
    "labour", "labor", "employment", "wage", "wages", "workforce", "quota",
    "trade", "export", "exports", "import", "imports", "customs", "investment",
    "startup", "entrepreneur", "licence", "license", "permit",
    "regulation", "regulations", "regulator", "policy", "policies",
    "laws", "parliament", "cabinet", "ministry", "minister", "budget",
    "subsidy", "subsidies", "incentive", "incentives", "fee", "fees",
    "privatisation", "privatization", "free zone", "central bank",
    "interest rate", "inflation", "rules", "rule change",
)

_KEYWORD_RE = re.compile(r"\b(?:" + "|".join(re.escape(k) for k in KEYWORDS) + r")\b", re.I)
_TAG_RE = re.compile(r"<[^>]+>")


def _clean(text: Any) -> str:
    """A feed's title as one plain line: no tags, entities decoded."""
    if not text:
        return ""
    plain = _TAG_RE.sub("", unescape(str(text)))
    return re.sub(r"\s+", " ", plain).strip()


def _plain(xml_text: str) -> str:
    """Drop namespace declarations and prefixes, so a sloppy feed still parses."""
    text = _XMLNS.sub("", xml_text)
    text = _TAG_PREFIX.sub(r"<\1\3", text)
    return _ATTR_PREFIX.sub(r"\1\3\4", text)


def _first_text(el: ET.Element, *names: str) -> str:
    """The first of `names` with text. `find` is checked with `is not None`:
    an element holding only text has no children, so it is falsy."""
    for name in names:
        found = el.find(name)
        if found is not None and found.text and found.text.strip():
            return found.text
    return ""


def _link_of(el: ET.Element) -> str:
    """RSS puts the url in the <link> text, Atom in its href."""
    found = el.find("link")
    if found is not None:
        href = (found.get("href") or "").strip()
        if href:
            return href
        if found.text and found.text.strip():
            return found.text.strip()
    guid = _first_text(el, "guid", "id")
    return guid if guid.lower().startswith("http") else ""


def _entries(xml_text: str) -> list[dict]:
    """RSS <item> and Atom <entry>, as plain dicts. A broken feed raises."""
    if _ENTITY_DECL.search(xml_text):
        raise ValueError("feed defines entities; refusing to parse it")
    try:
        root = ET.fromstring(_plain(xml_text))
    except ET.ParseError as e:
        raise ValueError(f"not a feed: {e}") from e

    entries = []
    for el in root.iter():
        if el.tag not in ("item", "entry"):
            continue
        title = _clean(_first_text(el, "title"))
        if not title:
            continue
        entries.append({
            "title": title,
            "link": _link_of(el),
            "date": _clean(_first_text(el, "pubDate", "date", "published", "updated")) or None,
            "guid": _clean(_first_text(el, "guid", "id")),
        })
    return entries


def _matches(title: str) -> bool:
    return bool(_KEYWORD_RE.search(title))


async def _get(url: str, *, client: httpx.AsyncClient | None = None) -> str:
    if client is not None:
        res = await client.get(url)
    else:
        async with httpx.AsyncClient(
            timeout=TIMEOUT_SECONDS,
            follow_redirects=True,
            headers={"User-Agent": _USER_AGENT},
        ) as hc:
            res = await hc.get(url)
    res.raise_for_status()
    if len(res.content) > MAX_FEED_BYTES:
        raise ValueError(f"feed is {len(res.content):,} bytes (limit {MAX_FEED_BYTES:,})")
    return res.text


class _PolicyFetcher:
    """One box: a source name for the tile, and the feeds that fill it."""

    MIN_INTERVAL_SECONDS = MIN_INTERVAL_SECONDS

    def __init__(self, slug: str, source: str, feeds: tuple[str, ...]):
        self.slug = slug
        self.SOURCE = source
        self.feeds = feeds

    async def fetch(self, *, client: httpx.AsyncClient | None = None) -> list[Item]:
        matched: list[tuple[str, dict]] = []
        unmatched: list[tuple[str, dict]] = []
        problems: list[str] = []

        for url in self.feeds:
            try:
                entries = _entries(await _get(url, client=client))
            except Exception as e:  # one dead feed must not cost the others
                problems.append(f"{_host(url)}: {e}")
                continue
            if not entries:
                problems.append(f"{_host(url)}: no items")
                continue

            for entry in entries[:MAX_ENTRIES_PER_FEED]:
                (matched if _matches(entry["title"]) else unmatched).append((url, entry))

        fell_back = False
        if not matched and unmatched:
            print(f"[board] {self.slug}: nothing matched the keywords, showing the newest")
            fell_back = True
            matched = unmatched[:UNFILTERED_FALLBACK]

        if not matched:
            reason = "; ".join(problems) or "no items in any feed"
            raise RuntimeError(f"{self.SOURCE}: {reason}"[:400])

        items = [_item(_publisher(url), url, entry, fell_back) for url, entry in matched]
        print(f"[board] {self.slug}: {len(items)} item(s) from {len(self.feeds) - len(problems)} feed(s)")
        return items[:MAX_ITEMS_PER_BOX]


def _item(source: str, feed: str, entry: dict, unfiltered: bool) -> Item:
    payload = {"feed": feed}
    if unfiltered:
        payload["unfiltered"] = True
    return Item(
        source=source,
        external_id=(entry["link"] or entry["guid"] or entry["title"])[:500],
        title=entry["title"],
        url=entry["link"] or None,
        published_at=entry["date"],
        payload=payload,
    )


def _publisher(url: str) -> str:
    host = _host(url)
    for domain, name in _PUBLISHERS.items():
        if host == domain or host.endswith("." + domain):
            return name
    return host


def _host(url: str) -> str:
    try:
        return url.split("://", 1)[1].split("/", 1)[0]
    except IndexError:
        return url


BOXES = {
    "policy-om": _PolicyFetcher(
        "policy-om",
        "Times of Oman",
        (
            "https://timesofoman.com/feed/oman-government",
            "https://timesofoman.com/feed",
            "https://timesofoman.com/feed/business",
        ),
    ),
    "policy-us": _PolicyFetcher(
        "policy-us",
        "Federal Register",
        ("https://www.federalregister.gov/api/v1/documents.rss?conditions%5Btype%5D%5B%5D=RULE",),
    ),
    "policy-in": _PolicyFetcher(
        "policy-in",
        "Economic Times",
        (
            "https://economictimes.indiatimes.com/news/economy/policy/rssfeeds/1373380680.cms",
            "https://www.business-standard.com/rss/economy-102.rss",
            "https://zerodha.com/z-connect/feed",
        ),
    ),
    "policy-au": _PolicyFetcher(
        "policy-au",
        "ABC News",
        (
            "https://www.abc.net.au/news/feed/51120/rss.xml",
            "https://www.smh.com.au/rss/business.xml",
        ),
    ),
    # The research left UAE as a gap (WAM, Gulf News, Khaleej Times, Zawya all
    # failed on 30/11). Arabian Business was checked live on 30/11 and answers
    # with RSS; it is a business/economy publication, so the keyword filter
    # carries the "policy" part.
    "policy-ae": _PolicyFetcher(
        "policy-ae",
        "Arabian Business",
        ("https://www.arabianbusiness.com/feed",),
    ),
    "policy-sg": _PolicyFetcher(
        "policy-sg",
        "The Straits Times",
        (
            "https://www.straitstimes.com/news/business/rss.xml",
            "https://www.straitstimes.com/news/singapore/rss.xml",
        ),
    ),
}

for _slug, _fetcher in BOXES.items():
    register(_slug, _fetcher)
