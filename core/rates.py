"""Fixed Income panel using the same sovereign series and readers as the homepage."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone

from core.markets import aligned_spread, download
from core.universe import SOVEREIGNS

# Preserve the original seven instruments and their order on the bond page.
PANEL = [
    ("UST 10Y", "US", "US"),
    ("OAT 10Y", "FR", "Europe"),
    ("BUND 10Y", "DE", "Bund"),
    ("BONO 10Y", "ES", "Europe"),
    ("OLO 10Y", "BE", "Europe"),
    ("GILT 10Y", "GB", "UK"),
    ("BTP 10Y", "IT", "Europe"),
]
BY_COUNTRY = {inst.country: inst for inst in SOVEREIGNS}


def fetch_sovereign_yields(as_of=None, max_age_days=75):
    """Load monthly histories independently, keeping partial results on failure."""
    today = as_of or datetime.now(timezone.utc).date()

    def load(entry):
        label, code, region = entry
        inst = BY_COUNTRY[code]
        row = dict(label=label, region=region, source=inst.source, series_id=inst.symbol,
                   value=None, date=None, stale=False, points=[])
        try:
            points = download(inst, today)
            day, value = points[-1]
            observed = date.fromisoformat(day)
            row.update(points=points, date=observed, value=value,
                       stale=(today - observed).days > max_age_days)
        except Exception as exc:
            row["error"] = type(exc).__name__
        return row

    with ThreadPoolExecutor(max_workers=3) as pool:
        return list(pool.map(load, PANEL))


def add_bund_spreads(rates):
    """Compute each spread on the most recent common month, never across dates."""
    bund = next((r["points"] for r in rates if r["region"] == "Bund"), [])
    enriched = []
    for row in rates:
        item = dict(row)
        points = item.pop("points")
        spread = aligned_spread(points, bund) if item["region"] == "Europe" else None
        item["spread_bp"] = spread[1] if spread else None
        item["spread_date"] = date.fromisoformat(spread[0]) if spread else None
        enriched.append(item)
    return enriched
