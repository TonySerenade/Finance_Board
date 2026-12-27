"""Public news and intraday comparisons. Portfolio data stays in the browser."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from html import unescape
import math
import re
from threading import RLock
from time import monotonic
from urllib.parse import urlencode, urlsplit
from xml.etree import ElementTree

import pandas as pd
import requests

from core.provider_fallbacks import diagnostic

UTC = timezone.utc
DAY = timedelta(hours=24)
BAR = timedelta(minutes=15)
MAX_AGE = timedelta(minutes=45)


def press_search(query):
    return "https://news.google.com/rss/search?" + urlencode({
        "q": query + " when:7d", "hl": "fr", "gl": "FR", "ceid": "FR:fr",
    })


FEEDS = {
    "Marchés": press_search('bourse CAC 40 OR Nasdaq OR "Wall Street"'),
    "Entreprises": press_search('résultats entreprises OR "CAC 40" OR "S&P 500"'),
    "Taux": press_search('obligations souveraines OR "taux directeurs" OR "rendements obligataires"'),
    "Économie": press_search('inflation OR "emploi américain" OR "croissance zone euro"'),
    "BCE": "https://www.ecb.europa.eu/rss/press.html",
    "Fed": "https://www.federalreserve.gov/feeds/press_all.xml",
}


def _stamp(value):
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        dt = parsedate_to_datetime(value)
    if dt.tzinfo is None:
        raise ValueError("Missing timezone")
    return dt.astimezone(UTC)


def _headline(raw):
    return " ".join(re.sub(r"<[^>]*>", "", unescape(raw)).split())


def headlines(data, feed, now):
    """RSS 2.0, RDF and Atom. Keep dates, titles and external links only."""
    if len(data) > 2_000_000 or b"\x00" in data or re.search(br"<!\s*(DOCTYPE|ENTITY)", data, re.I):
        raise ValueError("Invalid feed")
    root = ElementTree.fromstring(data)
    for el in root.iter():
        el.tag = el.tag.rsplit("}", 1)[-1]
    result = []
    for item in root.iter():
        if item.tag not in ("item", "entry"):
            continue
        link = item.find("link")
        if link is None:
            continue
        url = (link.get("href") or link.text or "").strip()
        try:
            parts = urlsplit(url)
            if parts.scheme != "https" or not parts.hostname or parts.username or len(url) > 2000:
                continue
            stamp = _stamp(next((item.findtext(tag) for tag in
                                ("pubDate", "date", "published", "updated") if item.findtext(tag)), ""))
        except (ValueError, TypeError, OverflowError):
            continue
        if not now - 14 * DAY <= stamp <= now:
            continue
        title = _headline(item.findtext("title") or "")
        source = _headline(item.findtext("source") or "") or feed
        if title.endswith(" - " + source):
            title = title[:-len(source)-3]
        if title:
            result.append(dict(title=title[:260], url=url, source=source[:60], topic=feed,
                               time=stamp.isoformat()))
    if not result and root.tag.lower() not in ("feed", "rss", "rdf"):
        raise ValueError("Not a news feed")
    return sorted(result, key=lambda x: x["time"], reverse=True)[:35]


def read_feed(name):
    with requests.get(FEEDS[name], timeout=(3, 7), stream=True,
                      headers={"User-Agent": "FinanceBoard/3.0 RSS reader"}) as response:
        response.raise_for_status()
        data = bytearray()
        for chunk in response.iter_content(chunk_size=32768):
            data.extend(chunk)
            if len(data) > 2_000_000:
                raise ValueError("Oversized feed")
    return headlines(bytes(data), name, datetime.now(UTC))


def intraday(closes, now):
    """Pair completed bars exactly one elapsed day apart, never two daily closes."""
    if not isinstance(closes.index, pd.DatetimeIndex) or closes.index.tz is None:
        raise ValueError("Expected timezone-aware quotes")
    bars = {}
    for start, close in zip(closes.index.tz_convert("UTC"), closes):
        end = start.to_pydatetime() + BAR
        if (now - 2*DAY <= end <= now and end.minute % 15 == 0 and not end.second
                and pd.notna(close) and math.isfinite(close) and close > 0):
            bars[end] = float(close)
    if not bars:
        return None
    latest = max(bars)
    prior = latest - DAY
    if now - latest > MAX_AGE or prior not in bars:
        return None
    return dict(start=prior.isoformat(), end=latest.isoformat(), before=bars[prior],
                after=bars[latest], pct=(bars[latest] / bars[prior] - 1) * 100)


def read_bars(symbol):
    import yfinance as yf
    frame = yf.Ticker(symbol).history(period="5d", interval="15m", prepost=False,
                                      auto_adjust=False, actions=False, timeout=7)
    if frame.empty:
        raise ValueError("Empty prices")
    return intraday(frame["Close"], datetime.now(UTC))


class Queue:
    """One bounded job per public key. An outage never blocks the daily feed."""
    def __init__(self, read, ttl):
        self.read = read
        self.ttl = ttl
        self.pool = ThreadPoolExecutor(max_workers=2)
        self.lock = RLock()
        self.pending = set()
        self.values = {}
        self.errors = {}
        self.deadlines = {}

    def _load(self, key):
        try:
            value = self.read(key)
        except Exception as exc:
            with self.lock:
                self.errors[key] = diagnostic(exc)
        else:
            with self.lock:
                self.values[key] = value
                self.errors.pop(key, None)
        finally:
            with self.lock:
                self.deadlines[key] = monotonic() + self.ttl
                self.pending.discard(key)

    def poll(self, keys, refresh=False):
        now = monotonic()
        with self.lock:
            for key in keys:
                if key not in self.pending and (refresh or now >= self.deadlines.get(key, 0)):
                    self.pending.add(key)
                    self.pool.submit(self._load, key)
            return self.values.copy(), self.errors.copy(), len(self.pending)


class DeskFeed:
    def __init__(self):
        self.news = Queue(read_feed, 300)
        self.prices = Queue(read_bars, 900)
        self.last = -float("inf")
        self.lock = RLock()

    def attach(self, snapshot, refresh=False):
        with self.lock:
            if refresh and monotonic() - self.last >= 60:
                self.last = monotonic()
            else:
                refresh = False
        groups, errors, count = self.news.poll(FEEDS, refresh)
        articles = sorted((article for batch in groups.values() for article in batch),
                          key=lambda a: a["time"], reverse=True)
        now = datetime.now(UTC)
        seen = set()
        news = []
        for article in articles:
            title = article["title"].casefold()
            if title in seen or article["url"] in seen or now - _stamp(article["time"]) > 14*DAY:
                continue
            seen.update((title, article["url"]))
            news.append(dict(article, cached=article["topic"] in errors))
        snapshot.update(news=news, newsErrors=errors, newsPending=count)
        markets = [r for r in snapshot["items"] if r["source"] == "Yahoo Finance"]
        first = {"SPX", "NDX", "CAC", "EURUSD", "BRENT", "NVDA", "AAPL", "MSFT", "BTC", "ETH"}
        symbols = [r["symbol"] for r in sorted(markets, key=lambda r: r["key"] not in first)]
        quotes, failures, queued = self.prices.poll(symbols, refresh)
        for row in markets:
            symbol = row["symbol"]
            price = quotes.get(symbol)
            row.pop("rolling", None)
            if price and now - _stamp(price["end"]) <= MAX_AGE and symbol not in failures:
                row["rolling"] = price
            row["rollingError"] = failures.get(symbol)
        snapshot["deskPending"] = count + queued
