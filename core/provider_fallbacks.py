"""Secondary public transports and a clearly dated, offline reference dataset."""
from dataclasses import dataclass
from datetime import date
from functools import lru_cache
import json
from pathlib import Path
import re

import pandas as pd
import requests

EUROSTAT_URL = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/irt_lt_mcby_m"
FRED_TABLE_URL = "https://fred.stlouisfed.org/data/"
ARCHIVE_DATE = date(2026, 12, 21)


@dataclass(frozen=True)
class Observations:
    points: list
    via: str
    error: str = ""
    archived: bool = False


@lru_cache(maxsize=1)
def _reference():
    path = Path(__file__).with_name(f"reference_{ARCHIVE_DATE}.json")
    return json.loads(path.read_text(encoding="utf-8"))


def reference(inst, today):
    """Values are in display units already. Never use them in an earlier as-of run."""
    if inst.source not in ("FRED", "BCE") or today < ARCHIVE_DATE:
        return []
    return _reference().get(inst.symbol, [])


def diagnostic(exc):
    """Expose status codes, never URLs, credentials or response bodies."""
    response = getattr(exc, "response", None)
    if response is not None and isinstance(response.status_code, int):
        return f"HTTP {response.status_code}"
    if isinstance(exc, requests.Timeout):
        return "Timeout"
    if isinstance(exc, requests.exceptions.SSLError):
        return "TLS"
    if isinstance(exc, requests.ConnectionError):
        return "ConnectionError"
    if isinstance(exc, (ValueError, KeyError, TypeError)):
        return "InvalidData"
    return type(exc).__name__


# Public FRED table pages have metadata rows followed by DATE / VALUE rows.
# Only accept a two-cell observation with an ISO date and a numeric value.
_ROW = re.compile(r"<tr\b[^>]*>(.*?)</tr\s*>", re.I | re.S)
_CELL = re.compile(r"<t[dh]\b[^>]*>(.*?)</t[dh]\s*>", re.I | re.S)
_TAG = re.compile(r"<[^>]*>")


def fred_table(text, symbol):
    pairs = []
    matched = False
    for row in _ROW.finditer(text):
        cells = [_TAG.sub("", v).replace("&nbsp;", "").strip()
                 for v in _CELL.findall(row.group(1))]
        if len(cells) != 2:
            continue
        day, value = cells
        if day.lower().rstrip(":") == "series id":
            if value != symbol:
                raise ValueError("Wrong FRED series")
            matched = True
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", day):
            pairs.append((day, value.replace(",", "")))
    if not matched or not pairs:
        raise ValueError("Invalid FRED table")
    return pd.Series(dict(pairs))


def eurostat_series(payload, country):
    """Decode JSON-stat only for one country's monthly convergence yields."""
    ids, sizes = payload["id"], payload["size"]
    dims = payload["dimension"]
    if (len(ids) != len(sizes) or "time" not in ids or "geo" not in ids
            or any(size != 1 for key, size in zip(ids, sizes) if key != "time")):
        raise ValueError("Ambiguous Eurostat response")
    if country not in dims["geo"]["category"]["index"]:
        raise ValueError("Wrong Eurostat country")
    if "freq" in ids and "M" not in dims["freq"]["category"]["index"]:
        raise ValueError("Wrong Eurostat frequency")
    periods = dims["time"]["category"]["index"]
    if isinstance(periods, list):
        periods = {month: i for i, month in enumerate(periods)}
    values = payload["value"]
    result = {}
    for month, i in periods.items():
        if not re.fullmatch(r"\d{4}-\d{2}", month):
            raise ValueError("Invalid Eurostat period")
        # Other dimensions are singletons, so the time index is the flat offset.
        value = values.get(str(i)) if isinstance(values, dict) else values[i]
        if value is not None:
            result[month + "-01"] = value
    if not result:
        raise ValueError("Empty Eurostat series")
    return pd.Series(result)
