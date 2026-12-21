"""Simulate provider failures without requiring credentials or a running UI."""
import json
import os
import unittest
from datetime import date
from time import monotonic, sleep
from unittest.mock import Mock, patch

import requests

from core.markets import MarketFeed, resolve
from core.provider_fallbacks import (
    ARCHIVE_DATE, EUROSTAT_URL, FRED_TABLE_URL, diagnostic, eurostat_series, fred_table, reference,
)
from core.rates import panel_rates
from core.universe import CURVE, MACRO, SOVEREIGNS, UNIVERSE

ITEMS = {item.key: item for item in UNIVERSE}
TODAY = date(2026, 12, 21)


def eurostat():
    return {
        "id": ["freq", "int_rt", "geo", "time"], "size": [1, 1, 1, 3],
        "dimension": {
            "freq": {"category": {"index": {"M": 0}}},
            "geo": {"category": {"index": {"FR": 0}}},
            "time": {"category": {"index": {"2026-10": 1, "2026-09": 0, "2026-11": 2}}},
        },
        "value": {"0": 3.10, "2": 3.18},
    }


@patch.dict(os.environ, {"FRED_API_KEY": ""})
class FallbackTests(unittest.TestCase):
    @patch("core.markets.requests.get")
    def test_public_fred_table_after_csv_failure(self, get):
        html = """<table><tr><th>Series ID</th><td>CPIAUCSL</td></tr></table>
        <table><tr><th scope="row">2025-11-01</th><td>200</td></tr>
        <tr><th>2026-10-01</th><td>.</td></tr>
        <tr><th>2026-11-01</th><td><span>205</span></td></tr></table>"""
        get.side_effect = [requests.Timeout(), Mock(text=html)]
        result = resolve(ITEMS["CPI"], TODAY)
        self.assertEqual(result.points, [["2026-11-01", 2.5]])
        self.assertEqual(result.via, "FRED · table")
        self.assertFalse(result.archived)
        self.assertEqual(get.call_args.args[0], FRED_TABLE_URL + "CPIAUCSL")
        with self.assertRaises(ValueError):
            fred_table(html, "UNRATE")

    @patch("core.markets.requests.get")
    def test_eurostat_after_malformed_ecb_csv(self, get):
        second = Mock()
        second.json.return_value = eurostat()
        get.side_effect = [Mock(content=b"<html>not a CSV</html>"), second]
        result = resolve(ITEMS["FR10M"], TODAY)
        self.assertEqual(result.via, "BCE via Eurostat")
        self.assertEqual(result.points, [["2026-09-01", 3.1], ["2026-11-01", 3.18]])
        self.assertEqual(get.call_args.args[0], EUROSTAT_URL)
        self.assertEqual(get.call_args.kwargs["params"]["geo"], "FR")

    def test_eurostat_rejects_mixed_countries_and_wrong_country(self):
        payload = eurostat()
        with self.assertRaises(ValueError):
            eurostat_series(payload, "DE")
        payload["size"][2] = 2
        with self.assertRaises(ValueError):
            eurostat_series(payload, "FR")

    def test_safe_error_status(self):
        error = requests.HTTPError("sensitive URL", response=Mock(status_code=429))
        self.assertEqual(diagnostic(error), "HTTP 429")

    def test_archive_coverage_and_no_future_values(self):
        self.assertEqual(sum(bool(reference(i, TODAY)) for i in UNIVERSE), 38)
        for inst in MACRO + CURVE + SOVEREIGNS:
            points = reference(inst, TODAY)
            self.assertGreaterEqual(len(points), 2)
            self.assertEqual(points, sorted(points))
            self.assertTrue(all(date.fromisoformat(d) <= ARCHIVE_DATE for d, _ in points))
            self.assertFalse(reference(inst, date(2026, 5, 1)))
            json.dumps(points, allow_nan=False)

    @patch("core.markets.datetime")
    @patch("core.markets.requests.get", side_effect=requests.Timeout())
    def test_cold_start_then_recovery(self, get, clock):
        clock.now.return_value.date.return_value = TODAY
        feed = MarketFeed(MACRO + CURVE + SOVEREIGNS)
        for pool in feed.pools.values():
            self.addCleanup(pool.shutdown)

        def completed():
            end = monotonic() + 3
            while (snapshot := feed.snapshot())["pending"] and monotonic() < end:
                sleep(.01)
            self.assertEqual(snapshot["pending"], 0)
            return snapshot

        with self.assertLogs("core.markets", level="WARNING"):
            first = feed.snapshot()
            self.assertTrue(all(i["archived"] and i["points"] for i in first["items"]))
            failed = completed()
        self.assertTrue(all(i["archived"] and "Timeout" in i["error"] for i in failed["items"]))
        self.assertEqual(len(panel_rates(failed)), 7)
        self.assertTrue(all(i["archived"] for i in panel_rates(failed)))
        france = next(i for i in failed["items"] if i["key"] == "FR10M")
        self.assertTrue(france["spread_archived"])
        self.assertEqual(france["spread"], ["2026-11-01", 152.0])
        get.side_effect = None
        get.return_value.text = "DATE,UNRATE\n2026-11-01,3.8"
        feed.snapshot(refresh=True, keys={"UNEMP"})
        recovered = next(i for i in completed()["items"] if i["key"] == "UNEMP")
        self.assertEqual(recovered["points"], [["2026-11-01", 3.8]])
        self.assertFalse(recovered["archived"])
        self.assertIsNone(recovered["error"])
