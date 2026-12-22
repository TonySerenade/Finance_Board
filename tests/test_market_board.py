"""Offline regression tests for the landing page."""
import json
import os
import unittest
from datetime import date
from threading import Event
from time import monotonic, sleep
from unittest.mock import Mock, patch

import pandas as pd

from core.markets import (
    ECB_DATA_URL, FRED_API_URL, FRED_CSV_URL, MarketFeed, aligned_spread,
    download, history, read_ecb, read_fred,
)
from core.rates import PANEL_KEYS, panel_rates
from core.pricing import price_bond
from core.universe import MACRO, SOVEREIGNS, UNIVERSE

REGISTRY = {item.key: item for item in UNIVERSE}
TODAY = date(2026, 3, 5)


class MarketDataTests(unittest.TestCase):
    def test_catalogue(self):
        self.assertEqual(len(REGISTRY), len(UNIVERSE))
        self.assertEqual(REGISTRY["DE10M"].symbol, "IRS.M.DE.L.L40.CI.0000.EUR.N.Z")
        self.assertEqual({i.country for i in SOVEREIGNS if i.source == "BCE"},
                         {"FR", "DE", "IT", "ES", "BE"})
        self.assertEqual({i.country for i in SOVEREIGNS if i.source == "FRED"},
                         {"US", "GB", "JP", "CA"})
        self.assertEqual(len(MACRO), 19)
        self.assertTrue(all(i.source == "FRED" for i in MACRO))
        self.assertEqual(REGISTRY["US10"].frequency, "D")
        self.assertEqual(REGISTRY["US10M"].frequency, "M")

    def test_ecb_csv_country_month_and_units(self):
        inst = REGISTRY["FR10M"]
        csv = ("KEY,FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE,OBS_STATUS\n"
               f"{inst.symbol},M,FR,2026-02,3.456,A\n"
               f"{inst.symbol},M,FR,2025-11,-0.05,A\n"
               f"{inst.symbol},M,FR,2025-12,0,A\n"
               f"{inst.symbol},M,FR,2026-01,,M\n"
               f"{inst.symbol},M,FR,2026-04,8,A\n"
               f"{REGISTRY['DE10M'].symbol},M,DE,2026-02,2.1,A\n")
        self.assertEqual(read_ecb(csv, inst, TODAY), [
            ["2025-11-01", -0.05], ["2025-12-01", 0.0], ["2026-02-01", 3.456]
        ])

    def test_ecb_rejects_bad_response(self):
        for text in ("<html>Unavailable</html>", "REF_AREA,TIME_PERIOD,OBS_VALUE\nIT,2026-01,3",
                     "KEY,TIME_PERIOD,OBS_VALUE\nwrong,2026-02,3",
                     "REF_AREA,TIME_PERIOD,OBS_VALUE\nFR,2026-01,."):
            with self.subTest(csv=text), self.assertRaises(ValueError):
                read_ecb(text, REGISTRY["FR10M"], TODAY)

    @patch("core.markets.requests.get")
    def test_ecb_endpoint_and_month_range(self, get):
        get.return_value.content = b"\xef\xbb\xbfREF_AREA,TIME_PERIOD,OBS_VALUE\nDE,2026-02,2.71"
        self.assertEqual(download(REGISTRY["DE10M"], TODAY), [["2026-02-01", 2.71]])
        self.assertEqual(get.call_args.args[0], ECB_DATA_URL + "/IRS/M.DE.L.L40.CI.0000.EUR.N.Z")
        params = get.call_args.kwargs["params"]
        self.assertEqual(params["format"], "csvdata")
        self.assertEqual(params["endPeriod"], "2026-03")
        self.assertRegex(params["startPeriod"], r"^\d{4}-\d{2}$")
        self.assertNotIn("api_key", params)

    @patch.dict(os.environ, {"FRED_API_KEY": ""})
    @patch("core.markets.requests.get")
    def test_fred_without_key(self, get):
        get.return_value.text = "observation_date,UNRATE\n2026-02-01,4.2"
        self.assertEqual(download(REGISTRY["UNEMP"], TODAY), [["2026-02-01", 4.2]])
        self.assertEqual(get.call_args.args[0], FRED_CSV_URL)
        self.assertEqual(get.call_args.kwargs["params"]["id"], "UNRATE")
        self.assertNotIn("api_key", get.call_args.kwargs["params"])

    @patch.dict(os.environ, {"FRED_API_KEY": "test-key"})
    @patch("core.markets.requests.get")
    def test_official_fred_api_same_transform(self, get):
        get.return_value.json.return_value = {"observations": [
            {"date": "2025-02-01", "value": "100"},
            {"date": "2025-03-01", "value": "."},
            {"date": "2026-02-01", "value": "103.4"},
        ]}
        self.assertEqual(download(REGISTRY["CPI"], TODAY), [["2026-02-01", 3.4]])
        self.assertEqual(get.call_args.args[0], FRED_API_URL)
        self.assertEqual(get.call_args.kwargs["params"]["series_id"], "CPIAUCSL")
        get.assert_called_once()

    @patch.dict(os.environ, {"FRED_API_KEY": "test-key"})
    @patch("core.markets.requests.get")
    def test_fred_api_failure_falls_back_to_public_csv(self, get):
        api, csv = Mock(), Mock()
        api.json.return_value = {"observations": []}
        csv.text = "DATE,SOFR\n2026-03-02,3.2"
        get.side_effect = [api, csv]
        with self.assertLogs("core.markets", level="WARNING") as logs:
            self.assertEqual(download(REGISTRY["SOFR"], TODAY), [["2026-03-02", 3.2]])
        self.assertNotIn("test-key", str(logs.output))
        self.assertEqual(get.call_args.args[0], FRED_CSV_URL)
        self.assertNotIn("api_key", get.call_args.kwargs["params"])

    def test_fixed_income_panel_sources_and_partial_outage(self):
        def fake(inst):
            if inst.country == "IT":
                raise TimeoutError
            if inst.country == "DE":
                return [["2026-01-01", 2.7]]
            return [["2026-01-01", 3.5], ["2026-02-01", 3.9]]

        feed = MarketFeed(fetch=fake)
        for pool in feed.pools.values():
            self.addCleanup(pool.shutdown)
        with patch("core.markets.reference", return_value=[]), self.assertLogs("core.markets"):
            end = monotonic() + 2
            while (snapshot := feed.snapshot(keys=PANEL_KEYS))["pending"] and monotonic() < end:
                sleep(.01)
            self.assertEqual(snapshot["pending"], 0)
        self.assertEqual(len(snapshot["items"]), 7)
        items = {r["label"]: r for r in panel_rates(snapshot)}
        self.assertEqual(len(items), 7)
        self.assertEqual(items["OAT 10Y"]["source"], "ECB")
        self.assertEqual(items["UST 10Y"]["source"], "FRED")
        self.assertEqual(items["OAT 10Y"]["value"], 3.9)
        self.assertEqual(items["OAT 10Y"]["spread_bp"], 80)
        self.assertEqual(items["OAT 10Y"]["spread_date"], date(2026, 1, 1))
        self.assertIsNone(items["BTP 10Y"]["spread_bp"])
        self.assertEqual(items["BTP 10Y"]["error"], "TimeoutError")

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

    @patch.dict(os.environ, {"FRED_API_KEY": ""})
    @patch("core.markets.requests.get")
    def test_dashboard_mixed_sources(self, get):
        def respond(url, params, **kwargs):
            if url == FRED_CSV_URL:
                return Mock(text="DATE,UNRATE\n2026-02-01,4.2")
            code = url.split("/IRS/M.")[1][:2]
            yield_pct = {"FR": 3.42, "DE": 2.71}[code]
            return Mock(content=f"REF_AREA,TIME_PERIOD,OBS_VALUE\n{code},2026-02,{yield_pct}".encode())

        get.side_effect = respond
        feed = MarketFeed([REGISTRY[k] for k in ("FR10M", "DE10M", "UNEMP")])
        for pool in feed.pools.values():
            self.addCleanup(pool.shutdown)
        end = monotonic() + 2
        while (snapshot := feed.snapshot())["pending"] and monotonic() < end:
            sleep(.01)
        self.assertEqual(snapshot["pending"], 0)
        france, germany, unemployment = snapshot["items"]
        self.assertEqual(france["spread"], ["2026-02-01", 71.0])
        self.assertEqual(germany["source"], "BCE")
        self.assertEqual(unemployment["points"], [["2026-02-01", 4.2]])
        self.assertEqual(get.call_count, 3)
        json.dumps(snapshot, allow_nan=False)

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
