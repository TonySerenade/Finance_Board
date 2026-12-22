"""Public releases, daily benchmark alignment and keyless cold starts."""
from datetime import date
from time import monotonic, sleep
from unittest import TestCase
from unittest.mock import Mock, patch

import requests

from core import trading_economics as te
from core.markets import DashboardFeed, MarketFeed
from core.rates import PANEL_KEYS

TODAY = date(2026, 12, 22)
INSTRUMENTS = {item.key: item for item in te.INSTRUMENTS}


def row(*cells):
    return "<tr>" + "".join(f"<td><span>{x}</span></td>" for x in cells) + "</tr>"


def release(day, period, actual, prior, label=""):
    return row(day, "1:30 PM", label, period, actual, prior, "99%", "88%")


def finish(feed):
    end = monotonic() + 4
    while (snapshot := feed.snapshot())["pending"]:
        if monotonic() >= end:
            raise TimeoutError("Feed did not finish")
        sleep(.01)
    return {r["key"]: r for r in snapshot["items"]}


class PublicDataTests(TestCase):
    def test_calendar_revisions_and_empty_actual(self):
        html = row("Non Farm Payrolls", "-6", "144", "Thousand", "Nov 2026")
        html += release("2026-11-06", "Oct", "165K", "60K")
        html += release("2026-12-04", "Nov", "&minus;6K", "144K")
        html += release("2026-12-21", "Dec", "", "70K")
        html += release("2027-01-05", "Dec", "40K", "99K")
        self.assertEqual(te.parse_page("NFP", html, TODAY),
                         [["2026-09-01", 60], ["2026-10-01", 144], ["2026-11-01", -6]])

    def test_decisions_claims_and_quarter_rollover(self):
        html = release("2026-12-17", "", "2.75%", "2.5%", "Deposit Facility Rate")
        self.assertEqual(te.parse_page("ECB", html, TODAY), [["2026-12-17", 2.75]])
        html = row("Initial Jobless Claims", "181") + release("2026-01-02", "Dec/27", "181K", "195K")
        self.assertEqual(te.parse_page("CLAIMS", html, TODAY),
                         [["2025-12-20", 195000], ["2025-12-27", 181000]])
        html = row("GDP Growth Rate", "4.3") + release("2026-01-21", "Q4", "4.3%", "-0.2%")
        self.assertEqual(te.parse_page("GDP", html, TODAY),
                         [["2025-07-01", -0.2], ["2025-10-01", 4.3]])

    def test_missing_month_and_wrong_country(self):
        html = row("Inflation Rate YoY", "3.7", "3.7", "percent", "Nov 2026")
        html += release("2026-12-10", "Nov", "3.7%", "")
        self.assertEqual(te.parse_page("CPI", html, TODAY), [["2026-11-01", 3.7]])
        for key in ["NFP", "FR10M"]:
            with self.assertRaises(ValueError):
                te.parse_page(key, html, TODAY)

    def test_bond_and_overnight_use_explicit_dates(self):
        html = "Actual 4.6390 Daily Change 0.08% The yield on France 10Y Bond Yield rose to 4.64% on December 22, 2026."
        html += row("France 10Y", "4.64", "", "0.075%", "-0.153%")
        self.assertEqual(te.parse_page("FR10M", html, TODAY), [["2026-12-22", 4.639]])
        with self.assertRaises(ValueError):
            te.parse_page("FR10M", html, date(2026, 12, 21))
        html = "Effective Federal Funds Rate in the United States remained unchanged at 4.14 percent on Thursday December 17."
        html += row("Effective Federal Funds Rate", "4.14", "4.14", "percent", "Dec 2026")
        self.assertEqual(te.parse_page("FED", html, TODAY), [["2026-12-17", 4.14]])

    @patch("core.trading_economics.datetime")
    def test_read_related_hicp_only(self, clock):
        clock.now.return_value.date.return_value = TODAY
        reader = te.PublicReader()
        old = row("Harmonised Inflation Rate YoY", "2.8", "", "percent", "Jul 2026")
        new = row("Harmonised Inflation Rate YoY", "2.7", "", "percent", "Nov 2026")
        new += release("2026-12-05", "Nov", "3.9%", "3.8%")
        with patch.object(reader, "_page", side_effect=[old, new]):
            self.assertEqual(reader(INSTRUMENTS["DEHICP"]), [["2026-11-01", 2.7]])

    @patch("core.trading_economics.requests.get")
    def test_keyless_and_stop_on_refusal(self, get):
        response = Mock(status_code=429, headers={"Retry-After": "1200"})
        response.raise_for_status.side_effect = requests.HTTPError(response=response)
        get.return_value = response
        reader = te.PublicReader()
        for key in ("CPI", "FR10M"):
            with self.assertRaises(requests.HTTPError):
                reader(INSTRUMENTS[key])
        self.assertEqual(get.call_count, 1)
        self.assertEqual(get.call_args.args, ("https://tradingeconomics.com/united-states/inflation-cpi",))
        self.assertGreater(reader.pause_until-monotonic(), 1100)

    @patch("core.markets.datetime")
    def test_dashboard_without_network(self, clock):
        clock.now.return_value.date.return_value = TODAY
        feed = DashboardFeed()
        for queue in [feed.public, feed.official]:
            queue.fetch = Mock(side_effect=requests.Timeout())
            for pool in queue.pools.values():
                self.addCleanup(pool.shutdown)
        with self.assertLogs("core.markets"):
            initial = feed.snapshot()
            rows = finish(feed)
        self.assertEqual(sum("te" in r for r in initial["items"]), 25)
        public = [r["te"] for r in rows.values() if "te" in r]
        self.assertTrue(all(r["archived"] and r["points"] and r["error"] for r in public))
        self.assertEqual(sum(r["group"] == "macro" for r in public), 16)
        self.assertEqual(rows["FR10M"]["te"]["spread"], ["2026-12-22", 140.64])
        self.assertEqual(rows["BE10M"]["te"]["spread"][0], "2026-12-21")
        self.assertEqual(rows["FR10M"]["frequency"], "M")
        self.assertEqual(rows["FR10M"]["te"]["frequency"], "D")
        self.assertTrue(all(r["points"] for r in rows.values() if r["group"] in {"macro", "rates"}))
        self.assertFalse(any("te" in r for r in feed.snapshot(keys=PANEL_KEYS)["items"]))

    @patch("core.markets.datetime")
    def test_retains_history_and_refuses_regressions(self, clock):
        clock.now.return_value.date.return_value = date(2026, 12, 23)
        inst = INSTRUMENTS["FR10M"]
        reader = Mock(side_effect=[[["2026-12-22", 4.63]], [["2026-12-23", 4.61]],
                                   [["2026-12-21", 4.59]]])
        feed = MarketFeed([inst], fetch=reader)
        for pool in feed.pools.values():
            self.addCleanup(pool.shutdown)
        first = finish(feed)["FR10M"]
        self.assertFalse(first["archived"])
        self.assertEqual(first["archive_dates"], ["2026-12-21"])
        feed.snapshot(refresh=True)
        second = finish(feed)["FR10M"]
        self.assertEqual(second["points"][-2:], [["2026-12-22", 4.63], ["2026-12-23", 4.61]])
        with self.assertLogs("core.markets"):
            feed._load(inst)
        self.assertEqual(finish(feed)["FR10M"]["points"], second["points"])
