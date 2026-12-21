"""Non-blocking shared feed. Worker threads never access a Streamlit context."""
import logging
import os
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict
from datetime import date, datetime, timedelta, timezone
from io import StringIO
from threading import RLock
from time import monotonic

import numpy as np
import pandas as pd
import requests

from core.universe import UNIVERSE

FRED_CSV_URL = "https://fred.stlouisfed.org/graph/fredgraph.csv"
FRED_API_URL = "https://api.stlouisfed.org/fred/series/observations"
ECB_DATA_URL = "https://data-api.ecb.europa.eu/service/data"
LOG = logging.getLogger(__name__)
STALE_DAYS = {"D": 5, "W": 15, "M": 75, "Q": 185}


def history(series, inst, today):
    """Deduplicate by local trading date. Never fill gaps for macro changes."""
    dates = pd.to_datetime(series.index, errors="coerce")
    if dates.tz is not None:
        dates = dates.tz_localize(None)
    values = pd.to_numeric(series, errors="coerce").to_numpy(dtype=float)
    data = pd.Series(values, index=dates.normalize()).replace([np.inf, -np.inf], np.nan)
    data = data[data.index <= pd.Timestamp(today)].dropna().sort_index()
    data = data[~data.index.duplicated(keep="last")]
    if inst.transform:
        offset = pd.DateOffset(months=12 if inst.transform == "yoy" else 1)
        prior = data.reindex(data.index - offset).to_numpy()
        if inst.transform == "yoy":
            data = 100 * (data / np.where(prior == 0, np.nan, prior) - 1)
        else:
            data = data - prior
    data = data.dropna()
    if data.empty:
        raise ValueError("No usable observations")
    # Keep two years of trading days or several years of macro history.
    return [[d.date().isoformat(), round(float(v), 7)] for d, v in data.tail(530).items()]


def read_fred(text, inst, today):
    frame = pd.read_csv(StringIO(text), na_values=["."])
    key = next((name for name in ("observation_date", "DATE") if name in frame), None)
    if not key or inst.symbol not in frame:
        raise ValueError("Invalid FRED response")
    return history(frame.set_index(key)[inst.symbol], inst, today)


def read_ecb(text, inst, today):
    """Parse one ECB SDMX-CSV series. A month denotes a period, not a quote date."""
    frame = pd.read_csv(StringIO(text), dtype=str, na_values=[".", "NaN"])
    frame.columns = frame.columns.str.strip().str.lstrip("\ufeff")
    if not {"TIME_PERIOD", "OBS_VALUE"}.issubset(frame.columns):
        raise ValueError("Invalid ECB CSV")
    if "KEY" in frame:
        frame = frame[frame["KEY"].str.strip().isin([inst.symbol, inst.symbol.removeprefix("IRS.")])]
    for field, expected in (("REF_AREA", inst.country), ("FREQ", "M")):
        if field in frame:
            frame = frame[frame[field].str.strip() == expected]
    if "KEY" not in frame and "REF_AREA" not in frame:
        raise ValueError("Missing ECB series identity")
    months = frame["TIME_PERIOD"].str.strip().str.extract(r"^(\d{4}-\d{2})(?:-\d{2})?$", expand=False)
    dates = pd.to_datetime(months, format="%Y-%m", errors="coerce")
    # Rates are already in percentage points, including zero and negative yields.
    return history(pd.Series(frame["OBS_VALUE"].to_numpy(), index=dates), inst, today)


def _get(url, params):
    response = requests.get(url, params=params, timeout=(3, 10),
                            headers={"User-Agent": "FinanceBoard/2.1 educational analytics"})
    response.raise_for_status()
    return response


def _fred(inst, today):
    start = today - timedelta(days=2200 if inst.frequency in ("M", "Q") else 810)
    key = os.getenv("FRED_API_KEY", "").strip()
    if key:
        try:
            response = _get(FRED_API_URL, {
                "api_key": key, "series_id": inst.symbol, "file_type": "json",
                "observation_start": start.isoformat(), "observation_end": today.isoformat(),
            })
            frame = pd.DataFrame(response.json()["observations"])
            return history(frame.set_index("date")["value"], inst, today)
        except (requests.RequestException, ValueError, KeyError, TypeError):
            # HTTP exception text can include a URL containing the API key.
            LOG.warning("FRED API unavailable for %s, using public CSV", inst.symbol)
    response = _get(FRED_CSV_URL, {"id": inst.symbol, "cosd": start.isoformat()})
    return read_fred(response.text, inst, today)


def download(inst, today=None):
    today = today or datetime.now(timezone.utc).date()
    if inst.source == "FRED":
        return _fred(inst, today)
    if inst.source == "BCE":
        flow, series = inst.symbol.split(".", 1)
        start = today - timedelta(days=2200)
        response = _get(f"{ECB_DATA_URL}/{flow}/{series}", {
            "format": "csvdata", "startPeriod": start.strftime("%Y-%m"),
            "endPeriod": today.strftime("%Y-%m"),
        })
        return read_ecb(response.content.decode("utf-8-sig"), inst, today)
    if inst.source != "Yahoo Finance":
        raise ValueError("Unknown provider")

    import yfinance as yf
    frame = yf.Ticker(inst.symbol).history(period="2y", interval="1d", auto_adjust=False,
                                           actions=False, timeout=8)
    return history(frame["Close"], inst, today)


def aligned_spread(left, right):
    """Return date and basis points for latest common observation."""
    reference = dict(right)
    for day, value in reversed(left):
        if day in reference:
            return [day, round((value - reference[day]) * 100, 2)]
    return None


class MarketFeed:
    """One bounded pool per provider, shared across sessions, one job per key."""

    def __init__(self, instruments=UNIVERSE, fetch=download):
        self.items = instruments
        self.fetch = fetch
        self.lock = RLock()
        self.pending = set()
        self.series = {}
        self.errors = {}
        self.next_try = {}
        self.last_refresh = -float("inf")
        self.pools = {
            "FRED": ThreadPoolExecutor(max_workers=3),
            "BCE": ThreadPoolExecutor(max_workers=2),
            "Yahoo Finance": ThreadPoolExecutor(max_workers=5),
        }

    def _load(self, inst):
        key = inst.key
        try:
            rows = self.fetch(inst)
            if not rows:
                raise ValueError("Empty feed")
        except Exception as exc:
            # Provider failures are isolated. Preserve the previous good series.
            LOG.warning("No data for %s (%s)", key, type(exc).__name__)
            with self.lock:
                self.errors[key] = type(exc).__name__
                self.next_try[key] = monotonic() + 300
                self.pending.discard(key)
            return
        with self.lock:
            self.series[key] = rows
            self.errors.pop(key, None)
            self.next_try[key] = monotonic() + (900 if inst.source == "Yahoo Finance" else 21600)
            self.pending.discard(key)

    def snapshot(self, refresh=False):
        now = monotonic()
        today = datetime.now(timezone.utc).date()
        with self.lock:
            if refresh and now - self.last_refresh >= 60:
                self.next_try.clear()
                self.last_refresh = now
            # Load the overview first, including its charts and ticker strip.
            priority = ["SPX", "NDX", "CAC", "EURUSD", "BRENT", "GOLD", "US10", "US2",
                        "DE10M", "FR10M", "CPI", "HICP", "FED", "ECB", "VIX"]
            order = {key: i for i, key in enumerate(priority)}
            for inst in sorted(self.items, key=lambda x: order.get(x.key, len(order))):
                if inst.key not in self.pending and now >= self.next_try.get(inst.key, 0):
                    self.pending.add(inst.key)
                    self.pools[inst.source].submit(self._load, inst)
            result = []
            for inst in self.items:
                points = self.series.get(inst.key, [])
                stale = bool(points and (today - date.fromisoformat(points[-1][0])).days
                             > STALE_DAYS[inst.frequency])
                row = dict(asdict(inst), points=points, stale=stale,
                           pending=inst.key in self.pending, error=self.errors.get(inst.key))
                if inst.group == "rates" and inst.frequency == "M" and inst.key != "DE10M":
                    row["spread"] = aligned_spread(points, self.series.get("DE10M", []))
                result.append(row)
            return {"items": result, "pending": len(self.pending),
                    "cooldown": max(0, round(self.last_refresh + 60 - now)) if refresh else 0}
