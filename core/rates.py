"""Project the shared market snapshot onto the Fixed Income panel."""
from datetime import date

PANEL = [
    ("UST 10Y", "US", "US"),
    ("OAT 10Y", "FR", "Europe"),
    ("BUND 10Y", "DE", "Bund"),
    ("BONO 10Y", "ES", "Europe"),
    ("OLO 10Y", "BE", "Europe"),
    ("GILT 10Y", "GB", "UK"),
    ("BTP 10Y", "IT", "Europe"),
]
PANEL_KEYS = {code + "10M" for _, code, _ in PANEL}


def panel_rates(snapshot):
    """Reuse the same observations, failure state and aligned spreads on both pages."""
    items = {item["key"]: item for item in snapshot["items"]}
    result = []
    for label, code, region in PANEL:
        item = items[code + "10M"]
        day, value = item["points"][-1] if item["points"] else (None, None)
        spread = item.get("spread") if region == "Europe" else None
        result.append(dict(
            label=label, region=region, value=value,
            date=date.fromisoformat(day) if day else None,
            spread_date=date.fromisoformat(spread[0]) if spread else None,
            spread_bp=spread[1] if spread else None,
            spread_archived=bool(spread and item.get("spread_archived")),
            source=item["via"].replace("BCE", "ECB"), series_id=item["symbol"],
            stale=item["stale"], archived=item["archived"],
            pending=item["pending"], error=item["error"] or "",
        ))
    return result
