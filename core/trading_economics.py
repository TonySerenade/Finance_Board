"""Read dated observations from the public, English Trading Economics pages."""
from dataclasses import replace
from datetime import date, datetime, timedelta, timezone
from html import unescape
import json
from pathlib import Path
import re
from time import monotonic, sleep

import requests

from core.universe import MACRO, SOVEREIGNS

SOURCE = "Trading Economics"
BASE = "https://tradingeconomics.com/"
REFERENCE_DATE = date(2026, 12, 22)
SERIES = json.loads(Path(__file__).with_suffix(".json").read_text(encoding="utf-8"))
INSTRUMENTS = [
    replace(inst, symbol=SERIES[inst.key]["path"], source=SOURCE, transform="",
            name="Dépôt BCE · annoncé" if inst.key == "ECB" else inst.name,
            frequency="D" if inst.group == "rates" else inst.frequency)
    for inst in SOVEREIGNS + MACRO if inst.key in SERIES
]
MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()


def reference(key, today):
    return SERIES[key]["points"] if today >= REFERENCE_DATE else []


def _text(html):
    return " ".join(unescape(re.sub(r"<[^>]*>", " ", html)).split()).replace("−", "-")


def _number(raw, key):
    # The calendar quotes payrolls and claims in thousands. The board uses
    # thousands for payrolls and individual people for claims.
    value = raw.replace(",", "").replace(" ", "").upper()
    if not re.fullmatch(r"[+-]?\d{1,9}(?:\.\d+)?[%KM]?", value):
        raise ValueError("Missing or invalid observation")
    multiplier = {"K": 1000, "M": 1000000}.get(value[-1], 1)
    if key == "NFP" and multiplier != 1:
        multiplier /= 1000
    return float(value.rstrip("%KM")) * multiplier


def _period(period, release, key):
    if key == "GDP":
        if not re.fullmatch(r"Q[1-4]", period):
            raise ValueError("Missing quarter")
        month, day, step = 3 * int(period[1]) - 2, 1, 3
    else:
        month = MONTHS.index(period[:3].title()) + 1
        day = int(period.split("/")[1]) if key == "CLAIMS" else 1
        step = 1
    current = date(release.year - int(month > release.month), month, day)
    if current > release:
        raise ValueError("Future period")
    if key == "CLAIMS":
        return current, current - timedelta(days=7)
    prior = date(current.year - int(month <= step), (month-step-1) % 12 + 1, 1)
    return current, prior


def _calendar(rows, key, today):
    # Keep empty cells in place. An empty Actual must never shift Previous,
    # Consensus or Forecast into the published column.
    data = {}
    for cells in sorted(rows, key=lambda row: row[0] if row else ""):
        if len(cells) < 6 or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", cells[0]):
            continue
        try:
            release = date.fromisoformat(cells[0])
            if release > today:
                continue
            if key == "ECB":
                if cells[2] == "Deposit Facility Rate" and cells[4].endswith("%"):
                    data[release] = _number(cells[4], key)
                continue
            current, prior = _period(cells[3], release, key)
            if key not in {"NFP", "CLAIMS", "MICH"} and not cells[4].endswith("%"):
                continue
            data[current] = _number(cells[4], key)
            if cells[5]:
                data[prior] = _number(cells[5], key)
        except (ValueError, IndexError):
            continue
    return data


def _daily(key, label, related, text):
    if key.endswith("10M"):
        match = re.search(
            r"yield on [^%]{1,90}?(?:10Y|10 Year)[^%]{0,60}% on ([A-Z][a-z]+) (\d{1,2}), (\d{4})",
            text, re.I)
        if not match:
            raise ValueError("Missing quote date")
        month, day, year = match.groups()
        value = _number(related[1], key)
        precise = re.search(r"\bActual\s+([-+]?\d+\.\d+)\s+Daily Change", text)
        if precise:
            raw = _number(precise[1], key)
            if abs(raw-value) <= 0.0051:
                value = raw
    else:
        match = re.search(re.escape(label) +
                          r" in the United States [^.]{1,55}?(-?\d+(?:\.\d+)?) percent on "
                          r"(?:[A-Za-z]+ )?([A-Za-z]+) (\d{1,2})\b", text)
        if not match or not re.fullmatch(r"[A-Za-z]{3} \d{4}", related[-1]):
            raise ValueError("Missing overnight rate date")
        raw, month, day = match.groups()
        if month[:3] != related[-1][:3]:
            raise ValueError("Inconsistent reference month")
        year = related[-1][-4:]
        value = _number(raw, key)
    observed = date(int(year), MONTHS.index(month[:3].title()) + 1, int(day))
    return {observed: value}


def parse_page(key, html, today, *, related_only=False):
    """No synthetic dates for market quotes. No inferred missing CPI months."""
    label = SERIES[key]["label"]
    html = re.sub(r"<(script|style)\b[^>]*>.*?</\1\s*>", "", html, flags=re.I | re.S)
    rows = [[_text(c) for c in re.findall(r"<t[dh]\b[^>]*>(.*?)</t[dh]\s*>", tr, re.I | re.S)]
            for tr in re.findall(r"<tr\b[^>]*>(.*?)</tr\s*>", html, re.I | re.S)]
    related = next((r for r in rows if len(r) >= 2 and r[0] == label), None)
    if not related and key != "ECB":
        raise ValueError("Wrong or missing Trading Economics series")
    if key.endswith("10M") or key in ("FED", "SOFR"):
        data = _daily(key, label, related, _text(html))
    else:
        data = {} if related_only else _calendar(rows, key, today)
        # A related table dates its latest observation, not its previous one.
        if (key not in {"CLAIMS", "ECB"} and len(related) >= 5
                and re.fullmatch(r"[A-Za-z]{3} \d{4}", related[4])):
            month = MONTHS.index(related[4][:3]) + 1
            if key == "GDP":
                month = 1 + 3 * ((month-1)//3)
            current = date(int(related[4][-4:]), month, 1)
            if current not in data:
                data[current] = _number(related[1], key)
    points = [[d.isoformat(), v] for d, v in sorted(data.items()) if d <= today]
    if not points:
        raise ValueError("No published data")
    return points


class PublicReader:
    """Used by a single worker. Respect refusals across all series and sessions."""
    def __init__(self):
        self.pause_until = self.next_request = 0
        self.refusal = None

    def _page(self, path):
        if monotonic() < self.pause_until:
            raise requests.HTTPError(response=self.refusal)
        sleep(max(0, self.next_request - monotonic()))
        self.next_request = monotonic() + 1
        response = requests.get(BASE + path, timeout=(3, 6), allow_redirects=False,
                                headers={"User-Agent": "FinanceBoard/2.2 educational analytics",
                                         "Accept-Language": "en"})
        if response.status_code in (401, 403, 429):
            retry = response.headers.get("Retry-After", "")
            self.pause_until = monotonic() + max(900, int(retry) if retry.isdigit() else 0)
            self.refusal = response
        response.raise_for_status()
        if response.status_code != 200:
            raise requests.HTTPError(response=response)
        return response.text

    def __call__(self, inst):
        today = datetime.now(timezone.utc).date()
        html = self._page(inst.symbol)
        points = parse_page(inst.key, html, today)
        # Some harmonised pages lag the country's other inflation releases.
        # Only read the specifically labelled HICP row on a different page.
        related_paths = {"FRHICP": "france/services-inflation", "DEHICP": "germany/inflation-cpi"}
        if inst.key in related_paths and (today - date.fromisoformat(points[-1][0])).days > 62:
            page = self._page(related_paths[inst.key])
            extra = parse_page(inst.key, page, today, related_only=True)
            if extra[-1][0] > points[-1][0]:
                return extra
        return points
