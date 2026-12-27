"""Instrument definitions. Units describe displayed levels, not changes."""
from dataclasses import dataclass


@dataclass(frozen=True)
class Instrument:
    key: str
    name: str
    country: str
    group: str
    unit: str
    source: str
    symbol: str
    frequency: str = "D"
    transform: str = ""
    precision: int = 2


def market(group, rows):
    return [
        Instrument(k, name, country, group, unit, "Yahoo Finance", symbol or k,
                   precision=digits[0] if digits else 2)
        for k, name, country, unit, symbol, *digits in rows
    ]


INDICES = market("indices", [
    ("SPX", "S&P 500", "US", "pts", "^GSPC"),
    ("NDX", "Nasdaq 100", "US", "pts", "^NDX"),
    ("DJI", "Dow Jones", "US", "pts", "^DJI"),
    ("SX5E", "Euro Stoxx 50", "EU", "pts", "^STOXX50E"),
    ("CAC", "CAC 40", "FR", "pts", "^FCHI"),
    ("DAX", "DAX", "DE", "pts", "^GDAXI"),
    ("UKX", "FTSE 100", "GB", "pts", "^FTSE"),
    ("NKY", "Nikkei 225", "JP", "pts", "^N225"),
    ("HSI", "Hang Seng", "HK", "pts", "^HSI"),
    ("VIX", "VIX", "US", "pts", "^VIX"),
    ("RTY", "Russell 2000", "US", "pts", "^RUT"),
    ("SMI", "Swiss Market", "CH", "pts", "^SSMI"),
    ("IBEX", "IBEX 35", "ES", "pts", "^IBEX"),
    ("MIB", "FTSE MIB", "IT", "pts", "FTSEMIB.MI"),
    ("SSE", "Shanghai Comp.", "CN", "pts", "000001.SS"),
    ("KOSPI", "KOSPI", "KR", "pts", "^KS11"),
    ("SENSEX", "BSE Sensex", "IN", "pts", "^BSESN"),
    ("ASX", "ASX 200", "AU", "pts", "^AXJO"),
    ("TSX", "TSX Composite", "CA", "pts", "^GSPTSE"),
    ("IBOV", "Bovespa", "BR", "pts", "^BVSP"),
])

STOCKS = market("stocks", [
    ("NVDA", "Nvidia", "US", "USD", ""),
    ("AAPL", "Apple", "US", "USD", ""),
    ("MSFT", "Microsoft", "US", "USD", ""),
    ("AMZN", "Amazon", "US", "USD", ""),
    ("GOOGL", "Alphabet", "US", "USD", ""),
    ("META", "Meta Platforms", "US", "USD", ""),
    ("TSLA", "Tesla", "US", "USD", ""),
    ("AVGO", "Broadcom", "US", "USD", ""),
    ("JPM", "JPMorgan Chase", "US", "USD", ""),
    ("BRK.B", "Berkshire B", "US", "USD", "BRK-B"),
    ("LLY", "Eli Lilly", "US", "USD", ""),
    ("XOM", "Exxon Mobil", "US", "USD", ""),
    ("GS", "Goldman Sachs", "US", "USD", ""),
    ("WMT", "Walmart", "US", "USD", ""),
    ("V", "Visa", "US", "USD", ""),
    ("NFLX", "Netflix", "US", "USD", ""),
    ("MC", "LVMH", "FR", "EUR", "MC.PA"),
    ("ASML", "ASML", "NL", "EUR", "ASML.AS"),
    ("SAP", "SAP", "DE", "EUR", "SAP.DE"),
    ("TTE", "TotalEnergies", "FR", "EUR", "TTE.PA"),
    ("AIR", "Airbus", "FR", "EUR", "AIR.PA"),
    ("RMS", "Hermès", "FR", "EUR", "RMS.PA"),
    ("BNP", "BNP Paribas", "FR", "EUR", "BNP.PA"),
    ("OR", "L’Oréal", "FR", "EUR", "OR.PA"),
    ("SU", "Schneider Electric", "FR", "EUR", "SU.PA"),
    ("SIE", "Siemens", "DE", "EUR", "SIE.DE"),
    ("NESN", "Nestlé", "CH", "CHF", "NESN.SW"),
    ("NOVO", "Novo Nordisk", "DK", "DKK", "NOVO-B.CO"),
    ("HSBA", "HSBC", "GB", "GBp", "HSBA.L"),
    ("TSMC", "Taiwan Semi.", "TW", "TWD", "2330.TW"),
    ("TENC", "Tencent", "HK", "HKD", "0700.HK"),
    ("SMSN", "Samsung Elec.", "KR", "KRW", "005930.KS"),
    ("TYO", "Toyota", "JP", "JPY", "7203.T"),
    ("SONY", "Sony Group", "JP", "JPY", "6758.T"),
    ("BABA", "Alibaba", "HK", "HKD", "9988.HK"),
    ("SFT", "SoftBank Group", "JP", "JPY", "9984.T"),
    ("RELI", "Reliance", "IN", "INR", "RELIANCE.NS"),
])

ETFS = market("etf", [
    ("CW8", "Amundi MSCI World", "FR", "EUR", "CW8.PA"),
    ("ESE", "BNP Easy S&P 500", "FR", "EUR", "ESE.PA"),
    ("VWCE", "Vanguard FTSE All-World", "DE", "EUR", "VWCE.DE"),
    ("SPY", "SPDR S&P 500", "US", "USD", ""),
    ("QQQ", "Invesco Nasdaq 100", "US", "USD", ""),
    ("IWM", "iShares Russell 2000", "US", "USD", ""),
    ("SHY", "Treasury 1–3 ans", "US", "USD", ""),
    ("IEF", "Treasury 7–10 ans", "US", "USD", ""),
    ("TLT", "Treasury 20 ans et +", "US", "USD", ""),
    ("LQD", "Crédit US IG", "US", "USD", ""),
    ("HYG", "Crédit US HY", "US", "USD", ""),
    ("TIP", "Treasury indexé inflation", "US", "USD", ""),
    ("GLD", "SPDR Gold Shares", "US", "USD", ""),
])

CROSS = market("fx", [
    ("EURUSD", "EUR/USD", "EU", "USD", "EURUSD=X", 4),
    ("USDJPY", "USD/JPY", "JP", "JPY", "JPY=X", 3),
    ("GBPUSD", "GBP/USD", "GB", "USD", "GBPUSD=X", 4),
    ("USDCHF", "USD/CHF", "CH", "CHF", "CHF=X", 4),
    ("EURGBP", "EUR/GBP", "EU", "GBP", "EURGBP=X", 4),
    ("EURJPY", "EUR/JPY", "EU", "JPY", "EURJPY=X", 3),
    ("AUDUSD", "AUD/USD", "AU", "USD", "AUDUSD=X", 4),
    ("USDCAD", "USD/CAD", "CA", "CAD", "CAD=X", 4),
    ("USDCNY", "USD/CNY", "CN", "CNY", "CNY=X", 4),
    ("EURDKK", "EUR/DKK", "EU", "DKK", "EURDKK=X", 4),
    ("EURHKD", "EUR/HKD", "EU", "HKD", "EURHKD=X", 4),
    ("EURTWD", "EUR/TWD", "EU", "TWD", "EURTWD=X", 3),
    ("EURKRW", "EUR/KRW", "EU", "KRW", "EURKRW=X", 2),
    ("EURINR", "EUR/INR", "EU", "INR", "EURINR=X", 3),
    ("EURCHF", "EUR/CHF", "EU", "CHF", "EURCHF=X", 4),
    ("DXY", "Dollar Index", "US", "pts", "DX-Y.NYB"),
]) + market("commodities", [
    ("BRENT", "Brent", "GB", "$/bbl", "BZ=F"),
    ("WTI", "WTI", "US", "$/bbl", "CL=F"),
    ("GOLD", "Or", "US", "$/oz", "GC=F"),
    ("SILVER", "Argent", "US", "$/oz", "SI=F", 3),
    ("COPPER", "Cuivre", "US", "$/lb", "HG=F", 4),
    ("GAS", "Gaz naturel", "US", "$/MMBtu", "NG=F", 3),
    ("WHEAT", "Blé", "US", "¢/bu", "ZW=F"),
    ("CORN", "Maïs", "US", "¢/bu", "ZC=F"),
]) + market("crypto", [
    ("BTC", "Bitcoin", "XX", "USD", "BTC-USD"),
    ("ETH", "Ether", "XX", "USD", "ETH-USD"),
])


def fred(key, name, country, symbol, freq="M", transform="", unit="%", group="macro"):
    return Instrument(key, name, country, group, unit, "FRED", symbol, freq, transform,
                      3 if group == "rates" else 2)


# ECB long-term interest rates for convergence purposes, monthly, 10 years.
# Keep the existing UI keys so saved favorites continue to work.
SOVEREIGNS = [
    Instrument(code+"10M", label+" 10 ans", code, "rates", "%", "BCE",
               f"IRS.M.{code}.L.L40.CI.0000.EUR.N.Z", "M", precision=3)
    for code, label in [
        ("DE", "Bund"), ("FR", "OAT"), ("IT", "BTP"), ("ES", "Bono"), ("BE", "OLO"),
    ]
] + [
    fred(code+"10M", label+" 10 ans", code, f"IRLTLT01{code}M156N", group="rates")
    for code, label in [
        ("GB", "Gilt"), ("US", "Treasury"), ("JP", "JGB"), ("CA", "Canada"),
    ]
]
CURVE = [
    fred("US"+term, "UST "+label, "US", "DGS"+term, "D", group="rates")
    for term, label in [
        ("3MO", "3 mois"), ("6MO", "6 mois"), ("1", "1 an"), ("2", "2 ans"),
        ("3", "3 ans"), ("5", "5 ans"), ("7", "7 ans"), ("10", "10 ans"),
        ("20", "20 ans"), ("30", "30 ans"),
    ]
]

MACRO = [
    fred("CPI", "IPC · sur un an", "US", "CPIAUCSL", transform="yoy"),
    fred("HICP", "IPCH · sur un an", "EU", "CP0000EZ19M086NEST", transform="yoy"),
    fred("FED", "Fed funds effectif", "US", "DFF", "D"),
    fred("ECB", "Dépôt BCE", "EU", "ECBDFR", "D"),
    fred("UNEMP", "Chômage", "US", "UNRATE"),
    fred("GDP", "PIB réel · T/T annualisé", "US", "A191RL1Q225SBEA", "Q"),
    fred("NFP", "Emplois non agricoles", "US", "PAYEMS", transform="diff", unit="k"),
    fred("PCE", "PCE sous-jacent · 1 an", "US", "PCEPILFE", transform="yoy"),
    fred("CORE", "IPC sous-jacent · 1 an", "US", "CPILFESL", transform="yoy"),
    fred("FRHICP", "IPCH · sur un an", "FR", "CP0000FRM086NEST", transform="yoy"),
    fred("DEHICP", "IPCH · sur un an", "DE", "CP0000DEM086NEST", transform="yoy"),
    fred("IP", "Production ind. · 1 an", "US", "INDPRO", transform="yoy"),
    fred("RETAIL", "Ventes détail · 1 an", "US", "RSAFS", transform="yoy"),
    fred("CLAIMS", "Inscriptions chômage", "US", "ICSA", "W", unit="pers."),
    fred("MICH", "Confiance Michigan", "US", "UMCSENT", unit="pts"),
    fred("SOFR", "SOFR", "US", "SOFR", "D"),
    fred("BE10", "Inflation implicite 10 ans", "US", "T10YIE", "D"),
    fred("HY", "High Yield · OAS", "US", "BAMLH0A0HYM2", "D"),
    fred("IG", "Investment Grade · OAS", "US", "BAMLC0A0CM", "D"),
]

UNIVERSE = INDICES + STOCKS + ETFS + CROSS + SOVEREIGNS + CURVE + MACRO
