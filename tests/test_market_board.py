"""Offline regression tests for the landing page."""
import json
import unittest
from datetime import date
from threading import Event
from time import monotonic, sleep

import pandas as pd

from core.markets import MarketFeed, aligned_spread, history, read_fred
from core.pricing import price_bond
from core.universe import UNIVERSE

REGISTRY = {item.key: item for item in UNIVERSE}
TODAY = date(2026, 3, 5)


class MarketDataTests(unittest.TestCase):
    def test_catalogue(self):
        self.assertEqual(len(REGISTRY), len(UNIVERSE))
        self.assertEqual(REGISTRY["DE10M"].symbol, "IRLTLT01DEM156N")
        self.assertEqual(REGISTRY["US10"].frequency, "D")
        self.assertEqual(REGISTRY["US10M"].frequency, "M")

    def test_daily_market_local_date_no_future_or_nonfinite(self):
        dates = pd.to_datetime(["2026-03-01", "2026-03-02", "2026-03-02",
                                "2026-03-04", "2026-03-06"]).tz_localize("Asia/Tokyo")
        closes = pd.Series([99, 100, 101, float("inf"), 111], index=dates)
        self.assertEqual(history(closes, REGISTRY["NKY"], TODAY),
                         [["2026-03-01", 99], ["2026-03-02", 101]])

    def test_fred_missing_and_unordered(self):
        text = "DATE,DGS10\n2026-03-05,.\n2026-03-03,4.35\n2026-03-01,4.31\n"
        self.assertEqual(read_fred(text, REGISTRY["US10"], TODAY),
                         [["2026-03-01", 4.31], ["2026-03-03", 4.35]])

    def test_discard_invalid(self):
        for text in ("Oops", "DATE,DGS10\n2026-03-05,.\n", "DATE,OTHER\n2026-03-05,10\n"):
            with self.assertRaises(ValueError):
                read_fred(text, REGISTRY["US10"], TODAY)

    def test_yoy_uses_calendar_month(self):
        text = ("observation_date,CPIAUCSL\n2025-01-01,200\n2025-02-01,.\n"
                "2026-01-01,205\n2026-02-01,208\n")
        self.assertEqual(read_fred(text, REGISTRY["CPI"], TODAY), [["2026-01-01", 2.5]])

    def test_payrolls_do_not_bridge_gap(self):
        text = "DATE,PAYEMS\n2025-11-01,12345\n2026-01-01,12550\n2026-02-01,12510\n"
        self.assertEqual(read_fred(text, REGISTRY["NFP"], TODAY), [["2026-02-01", -40]])

    def test_spread_on_common_date_only(self):
        left = [["2025-12-01", 3.42], ["2026-01-01", 3.35]]
        right = [["2025-12-01", 2.81], ["2026-02-01", 2.90]]
        self.assertEqual(aligned_spread(left, right), ["2025-12-01", 61])
        self.assertIsNone(aligned_spread(left, right[1:]))

    def test_nonblocking_cache_and_partial_failure(self):
        ready = Event()
        calls = []

        def fake(item):
            calls.append(item.key)
            ready.wait(timeout=2)
            if calls.count(item.key) > 1:
                raise TimeoutError
            return [["2019-01-01", 99.0]]

        feed = MarketFeed([REGISTRY["SPX"]], fake)
        for pool in feed.pools.values():
            self.addCleanup(pool.shutdown)

        def completed():
            end = monotonic() + 2
            while monotonic() < end:
                payload = feed.snapshot()
                if not payload["pending"]:
                    json.dumps(payload, allow_nan=False)
                    return payload["items"][0]
                sleep(.01)
            self.fail("Feed never completed")

        self.assertEqual(feed.snapshot()["pending"], 1)
        self.assertEqual(feed.snapshot()["pending"], 1)
        ready.set()
        first = completed()
        self.assertTrue(first["stale"])
        self.assertEqual(calls, ["SPX"])
        with self.assertLogs("core.markets", level="WARNING"):
            feed.snapshot(refresh=True)
            failed = completed()
        self.assertEqual(failed["points"], first["points"])
        self.assertEqual(failed["error"], "TimeoutError")
        self.assertFalse(feed.snapshot(refresh=True)["pending"])
        self.assertEqual(len(calls), 2)

    def test_pricing_remains_available(self):
        self.assertAlmostEqual(price_bond(1000, .03, .03, 5, 2), 1000)


if __name__ == "__main__":
    unittest.main()
