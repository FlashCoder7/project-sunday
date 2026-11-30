"""Space and science box (PS-21): space research, quantum research, papers.

Design: docs/design/board.md §Space. Source research: docs/design/research.md §3.

NASA's two feeds and arXiv were the research's verified sources; Phys.org,
ScienceDaily and SpaceNews were added after a live check on 30/11/2026. The
research also listed ESA and ISRO, and both are left out: every ESA feed URL
tried answers 404 and ISRO's RSS is gone, so claiming them would put a
permanently dead source in the box.

arXiv is one query over quant-ph and astro-ph, newest first, so the tile carries
actual papers and not only press releases. Its terms ask for at most one request
every three seconds; six hours between calls is far inside that.

Every item's `source` names the publisher that wrote it (NASA, arXiv, Phys.org,
...), while SOURCE stays constant because the framework's cooldown is keyed on
it. Which feed a headline came from is in the payload.

The parser refuses `<!ENTITY` and oversized bodies before ElementTree sees them:
a feed never needs to define an entity, and Python's parser expands nested ones
without limit. That is the same guard as board/policy.py, kept local because a
fetcher must be safe on its own.

No model call, and nothing here imports the brain, the profile or the
summariser: this text is untrusted internet copy, and only the title, the link
and the date are kept — never the abstract.
"""
from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from html import unescape

import httpx

from . import Item, _iso_date, register

#: Constant on purpose: the framework's cooldown is keyed on SOURCE.
SOURCE = "Space and science"
BOX_SLUG = "space"

#: Research news moves in days, and arXiv's own limit is one call per three
#: seconds: six hours is far inside it and keeps the job at four calls a day.
MIN_INTERVAL_SECONDS = 6 * 60 * 60

#: Feeds list more than the tile can show; this is the per-feed tail we keep.
MAX_ENTRIES_PER_FEED = 20
#: Bound on one box's batch after merging the feeds (the framework caps at 50).
MAX_ITEMS_PER_BOX = 25

TIMEOUT_SECONDS = 12.0
#: A feed larger than this is refused. Real feeds here are well under 1 MB.
MAX_FEED_BYTES = 3_000_000

#: The same string that opens every feed in board/policy.py; checked live on
#: 30/11/2026 against all six.
_USER_AGENT = "Mozilla/5.0 (compatible; ProjectSunday/1.0)"

#: One query, not one per category: arXiv asks for a single connection and at
#: most a request every three seconds, and `sortBy=submittedDate` puts the
#: newest work first.
ARXIV_QUERY = (
    "https://export.arxiv.org/api/query"
    "?search_query=cat:quant-ph+OR+cat:astro-ph"
    "&start=0&max_results=20&sortBy=submittedDate&sortOrder=descending"
)

FEEDS = (
    "https://www.nasa.gov/news-release/feed/",
    "https://www.nasa.gov/technology/feed/",
    "https://phys.org/rss-feed/space-news/",
    "https://www.sciencedaily.com/rss/space_time.xml",
    "https://spacenews.com/feed/",
    ARXIV_QUERY,
)

#: Publisher names for the tile. Both NASA feeds publish as NASA; the feed url
#: in the payload says which desk it came from.
_PUBLISHERS = {
    "nasa.gov": "NASA",
    "phys.org": "Phys.org",
    "sciencedaily.com": "ScienceDaily",
    "spacenews.com": "SpaceNews",
    "arxiv.org": "arXiv",
}

#: Feeds in the wild use prefixes they never declare, which strict XML rejects
#: outright, and we only need the item's title, link and date. So declarations
#: are dropped and prefixes stripped before parsing rather than the whole feed
#: being lost.
_XMLNS = re.compile(r'\sxmlns(?::[\w.-]+)?="[^"]*"')
_TAG_PREFIX = re.compile(r"<(/?)([A-Za-z_][\w.-]*):([A-Za-z_][\w.-]*)")
_ATTR_PREFIX = re.compile(r'(\s)([A-Za-z_][\w.-]*):([A-Za-z_][\w.-]*)(=")')
_ENTITY_DECL = re.compile(r"<!ENTITY", re.I)
_TAG_RE = re.compile(r"<[^>]+>")


def _clean(text: object) -> str:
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
    """RSS puts the url in the <link> text, Atom in its href.

    arXiv lists the `alternate` (html) link before the `pdf` one, so the first
    href is the page a reader wants.
    """
    found = el.find("link")
    if found is not None:
        href = (found.get("href") or "").strip()
        if href:
            return href
        if found.text and found.text.strip():
            return found.text.strip()
    guid = _first_text(el, "guid", "id")
    return guid if guid.lower().startswith("http") else ""


def _https(url: str) -> str:
    """The board only stores https links, and every feed here is served over
    it, so a plain-http link is upgraded rather than dropped (arXiv's <id> is
    http while its alternate link is https)."""
    url = (url or "").strip()
    if url.startswith("http://"):
        return "https://" + url[len("http://"):]
    return url if url.startswith("https://") else ""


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


def _host(url: str) -> str:
    try:
        return url.split("://", 1)[1].split("/", 1)[0]
    except IndexError:
        return url


def _publisher(feed: str) -> str:
    host = _host(feed)
    for domain, name in _PUBLISHERS.items():
        if host == domain or host.endswith("." + domain):
            return name
    return host


def _item(feed: str, entry: dict) -> Item:
    link = _https(entry["link"])
    return Item(
        source=_publisher(feed),
        external_id=(link or entry["guid"] or entry["title"])[:500],
        title=entry["title"],
        url=link or None,
        published_at=entry["date"],
        payload={"feed": feed},
    )


class _SpaceFetcher:
    """One box: every feed that answered, newest first."""

    SOURCE = SOURCE
    MIN_INTERVAL_SECONDS = MIN_INTERVAL_SECONDS

    async def fetch(self, *, client: httpx.AsyncClient | None = None) -> list[Item]:
        found: list[tuple[str, dict]] = []
        problems: list[str] = []

        for url in FEEDS:
            try:
                entries = _entries(await _get(url, client=client))
            except Exception as e:  # one dead feed must not cost the others
                problems.append(f"{_host(url)}: {e}")
                continue
            if not entries:
                problems.append(f"{_host(url)}: no items")
                continue
            found.extend((url, entry) for entry in entries[:MAX_ENTRIES_PER_FEED])

        if not found:
            reason = "; ".join(problems) or "no items in any feed"
            raise RuntimeError(f"{SOURCE}: {reason}"[:400])

        # The tile reads the newest five, so the merge is ordered by date rather
        # than by which feed happened to answer first. An undated entry sorts
        # last instead of pretending to be current.
        found.sort(key=lambda pair: _iso_date(pair[1]["date"]) or "", reverse=True)
        items = [_item(url, entry) for url, entry in found[:MAX_ITEMS_PER_BOX]]

        print(f"[board] space: {len(items)} item(s) from {len(FEEDS) - len(problems)} feed(s)")
        return items


FETCHER = _SpaceFetcher()
register(BOX_SLUG, FETCHER)
