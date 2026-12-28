from datetime import datetime, timedelta, timezone
from threading import Event
from time import sleep, monotonic
from unittest import TestCase
from unittest.mock import Mock, patch

import pandas as pd
import requests

from core.desk import DeskFeed, Queue, headlines, intraday
from core.universe import STOCKS, ETFS, CROSS

NOW = datetime(2026, 3, 10, 15, 5, tzinfo=timezone.utc)


class RollingTests(TestCase):
    def test_exact_elapsed_day_closed_bars_only(self):
        times = pd.to_datetime(["2026-03-09 14:45Z", "2026-03-10 14:45Z", "2026-03-10 15:00Z"])
        prices = pd.Series([100, 103, 999], index=times.tz_convert("America/New_York"))
        pair = intraday(prices, NOW)
        self.assertAlmostEqual(pair["pct"], 3)
        self.assertEqual(pair["end"], "2026-03-10T15:00:00+00:00")
        self.assertEqual(pair["start"], "2026-03-09T15:00:00+00:00")

    def test_missing_bar_or_weekend_or_stale(self):
        for start in ["2026-03-09 14:30Z", "2026-03-06 14:45Z", "2026-03-09 15:00Z"]:
            times = pd.to_datetime([start, "2026-03-10 14:45Z"])
            self.assertIsNone(intraday(pd.Series([100, 101], index=times), NOW))
        times = pd.to_datetime(["2026-03-09 14:45Z", "2026-03-10 14:45Z"])
        self.assertIsNone(intraday(pd.Series([100, 101], index=times), NOW + timedelta(hours=1)))
        self.assertIsNone(intraday(pd.Series([0, 101], index=times), NOW))
        with self.assertRaises(ValueError):
            intraday(pd.Series([100, 101], index=times.tz_localize(None)), NOW)

    def test_currency_coverage(self):
        pairs = {i.key for i in CROSS if i.group == "fx"}
        for r in STOCKS + ETFS + [i for i in CROSS if i.group == "crypto"]:
            if r.unit != "EUR":
                self.assertIn("EUR" + ("GBP" if r.unit == "GBp" else r.unit), pairs)


class NewsTests(TestCase):
    def test_rss_titles_links_and_time_bounds(self):
        def item(url, stamp):
            return f"""<item><title><![CDATA[<em>Rates</em> &amp; credit - Journal]]></title>
                <link>{url}</link><pubDate>{stamp}</pubDate><source>Journal</source></item>"""
        good = "Tue, 10 Mar 2026 15:00:00 +0100"
        url = "https://example.org/a"
        body = item(url, good) + item("javascript:invalid", good) + item(url, "invalid")
        body += item(url, "2026-03-12T10:00:00Z") + item(url, "2025-03-10T12:00:00Z")
        parsed = headlines(f"<rss><channel>{body}</channel></rss>".encode(), "Taux", NOW)
        self.assertEqual(parsed, [dict(title="Rates & credit", url=url, topic="Taux",
                                       source="Journal", time="2026-03-10T14:00:00+00:00")])

    def test_rdf_and_atom(self):
        raw = b"""<rdf:RDF xmlns:rdf="urn:rdf" xmlns:dc="urn:dc"><item>
        <title>Release</title><link>https://example.org/r</link>
        <dc:date>2026-03-10T12:00:00Z</dc:date></item></rdf:RDF>"""
        self.assertEqual(headlines(raw, "BCE", NOW)[0]["source"], "BCE")
        raw = b"""<feed xmlns="urn:atom"><entry><title>Press</title>
        <link href="https://example.org/a"/><updated>2026-03-10T12:00:00Z</updated></entry></feed>"""
        self.assertEqual(headlines(raw, "Fed", NOW)[0]["url"], "https://example.org/a")

    def test_reject_invalid_xml_documents(self):
        for raw in [b"<!DOCTYPE rss><rss/>", b"<html>blocked</html>", b"x"*2_000_001]:
            with self.assertRaises(ValueError):
                headlines(raw, "BCE", NOW)

    def test_queue_dedup_and_recovery(self):
        gate = Event()
        def slow(key):
            gate.wait(2)
            return key
        loader = Mock(side_effect=slow)
        queue = Queue(loader, 300)
        self.addCleanup(queue.pool.shutdown)
        def done():
            end = monotonic()+3
            while (data := queue.poll(["a"]))[2]:
                self.assertLess(monotonic(), end)
                sleep(.01)
            return data[:2]
        self.assertEqual(queue.poll(["a"])[2], 1)
        self.assertEqual(queue.poll(["a"], True)[2], 1)
        gate.set()
        self.assertEqual(done(), ({"a":"a"}, {}))
        self.assertEqual(loader.call_count, 1)
        loader.side_effect = requests.Timeout()
        queue.poll(["a"], True)
        self.assertEqual(done(), ({"a":"a"}, {"a":"Timeout"}))
        loader.side_effect = lambda _: "recovered"
        queue.poll(["a"], True)
        self.assertEqual(done(), ({"a":"recovered"}, {}))

    @patch("core.desk.datetime", wraps=datetime)
    def test_join_dedup_and_scoped_failure(self, clock):
        clock.now.return_value = NOW
        desk = DeskFeed()
        news = dict(title="Rates", source="Fed", url="https://example.org", topic="Fed", time=NOW.isoformat())
        desk.news.poll = Mock(return_value=({"Fed":[news, news]}, {"Fed":"Timeout"}, 0))
        pair = {"end":NOW.isoformat()}
        desk.prices.poll = Mock(return_value=({"ABC":pair}, {}, 1))
        snapshot = {"items":[dict(key="ABC",symbol="ABC",source="Yahoo Finance"),dict(source="FRED")]}
        desk.attach(snapshot)
        self.assertEqual(len(snapshot["news"]), 1)
        self.assertTrue(snapshot["news"][0]["cached"])
        self.assertEqual(snapshot["items"][0]["rolling"], pair)
        self.assertNotIn("rolling", snapshot["items"][1])
        self.assertEqual(snapshot["deskPending"], 1)
        desk.prices.poll.assert_called_once_with(["ABC"], False)
