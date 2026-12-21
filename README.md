# Finance Board — Markets & Fixed Income

A **Streamlit** market overview and fixed-income analytics terminal. Finance Board combines single-bond valuation, interest-rate risk analysis, scenario stress testing, and historical sovereign yield monitoring in a terminal-inspired interface.

> **Status:** Personal project under active development. Educational analytics, not a live trading or investment decision system.

## Features

### Market overview

The French landing page tracks **113 series**. Use **Fixed Income** to open the existing bond terminal at `/risk`. The bond engine remains usable if every market provider is offline.

- 20 indices including VIX, 37 equities, 10 FX and dollar index series, 8 commodity futures.
- Nine monthly sovereign 10-year benchmarks and a daily US Treasury curve from 3 months to 30 years. Bund spreads use the latest common month, with an asterisk if it differs from the displayed yield month. The US curve compares its most recent common date with the last common date at least 30 days earlier.
- 19 macro and credit series covering inflation, employment, GDP, policy rates, retail sales, industrial production and credit spreads.
- Select an instrument or press `/` to search. Filter and sort a market list, star instruments locally, inspect the chart, or compare two series of the same frequency on common dates rebased to 100. The toolbar exports full series history. The footer exports the current list or the entire universe from the overview.

**Data conventions**

Yahoo Finance via yfinance supplies daily Close observations without automatic dividend adjustment. Quotes may include an unfinished session. Commodity futures can roll between contracts. The [ECB Data Portal](https://data.ecb.europa.eu/data/datasets/IRS) supplies monthly 10-year convergence yields for Germany, France, Italy, Spain and Belgium. Both dashboards use the same ECB IRS series. FRED supplies all 19 macro and credit indicators, the US Treasury curve and non-EU yields. Observation dates can differ from release dates. Annual inflation and growth compare equal calendar months. Payroll changes use consecutive months. Price changes are percentages, sovereign changes are basis points and macro changes are differences in displayed units.

The shared background cache refreshes on demand after 15 minutes for Yahoo or 6 hours for FRED and the ECB. The open dashboard polls while loading, retries failed series after five minutes and otherwise checks every 15 minutes. Manual refresh has a shared 60-second cooldown. Failed series retain their last good history in memory, if any. An exclamation mark identifies a failed refresh or a series older than 5 daily, 15 weekly, 75 monthly or 185 quarterly calendar days respectively. The source diagnostics show HTTP status codes or the failure type without exposing request URLs. The app uses no simulated quotes.

**Provider setup**

No key is required for the ECB SDMX service or FRED's public CSV downloads. If the server has a `FRED_API_KEY` environment variable, the app first requests the [FRED observations API](https://fred.stlouisfed.org/docs/api/fred/series_observations.html) and falls back to FRED CSV on failure. Keep the key in server configuration and out of Git. The Streamlit host needs outbound HTTPS access to `data-api.ecb.europa.eu`, `fred.stlouisfed.org` and, when configured, `api.stlouisfed.org`. The app never sends the key to the browser.

If a FRED CSV fails, the server reads the [public observation table](https://fred.stlouisfed.org/data/UNRATE) for the corresponding series. If the ECB endpoint fails, the server checks the [Eurostat monthly convergence dataset](https://ec.europa.eu/eurostat/databrowser/view/irt_lt_mcby_m/default/table) at `ec.europa.eu`. Eurostat [documents the ECB collection process](https://ec.europa.eu/eurostat/cache/metadata/en/irt_lt_mcby_esms.htm). A single country and monthly frequency are required.

**Historical reference data**

The dashboard marks archived observations and derived spreads with **A**. When no successful download exists, these values appear during loading or on failure. Each successful series replaces its reference independently. The reference does not provide complete chart history. Select **Diagnostic des sources** to see failed downloads. The archive is never counted as a successful refresh.

The file `core/reference_2026-12-21.json` contains a small historical extract in display units, keyed by provider series ID. Each pair is an observation date and value. The extract is disabled for as-of dates earlier than 21 December 2026.

- FRED observations were taken from the individual [FRED](https://fred.stlouisfed.org/) data tables at `https://fred.stlouisfed.org/data/{series_id}` and the corresponding series pages. The extract includes the last four available observations after applying the transformations in `core/universe.py`. Annual growth and monthly payroll changes are already computed. Missing year-ago observations are skipped.
- EU observations cover October and November 2026. The October ECB [IRS publication](https://nvdium.com/en/articles/949809482) and November [Eurostat figures compiled by 500metrics](https://500metrics.com/government-debt) are historical snapshots of the same convergence series. The online readers query the ECB and Eurostat directly. The archive is for educational use and can differ from subsequent revisions.

### Bond pricing
- Configure an individual fixed-rate bond: name, issuer, ISIN, face value, coupon, yield to maturity (YTM), issue date, maturity date, and annual or semiannual coupon frequency.
- Generate a schedule of future coupon and principal cash flows.
- Calculate **dirty price**, **clean price**, and **accrued interest** using a discounted cash-flow model.

### Interest-rate risk
- **Macaulay duration** and **modified duration**.
- **DV01** (price sensitivity to a one-basis-point yield change).
- **Convexity** for second-order yield sensitivity.

### Rate Shock Monitor
- Fixed parallel YTM shocks of **±10, ±20, ±30, ±50, and ±100 basis points**.
- Compare **exact repricing P&L** with a **duration-plus-convexity approximation**.
- Inspect approximation errors in a table and P&L in a Plotly bar chart.

### Sovereign Yield Board
- Historical **10-year sovereign benchmark yields** for the US, France, Germany, Spain, Belgium, the UK, and Italy.
- Monthly data from **ECB** for the five EU countries and **OECD via FRED** for the US and UK.
- European sovereign yield spreads versus the German Bund.
- Observation dates, stale-data indicators, and source-series diagnostics.
- The same shared six-hour rates cache as the overview. The panel checks the cache every 15 seconds and supports manual refresh.

## Getting started

Requires **Python 3.10+**.

```bash
git clone https://github.com/TonySerenade/Finance_Board.git
cd Finance_Board
python -m venv .venv
```

Activate the environment:

**Windows (PowerShell):**
```powershell
.venv\Scripts\Activate.ps1
```

**macOS / Linux:**
```bash
source .venv/bin/activate
```

Install dependencies and launch the dashboard:

```bash
pip install -r requirements.txt
streamlit run app.py
```

Open the local address shown by Streamlit (typically `http://localhost:8501`).

## Project architecture

```text
Finance_Board/
├── app.py                 # Navigation and market component
├── market_cache.py        # Shared Streamlit resource for both pages
├── bond_terminal.py       # Bond dashboard and risk charts
├── terminal/              # HTML, CSS and JavaScript, no build step
├── tests/                 # Offline market-data regression tests
├── core/
│   ├── markets.py         # Concurrent data access and transformations
│   ├── provider_fallbacks.py  # Alternate transports and archive metadata
│   ├── universe.py        # Instruments, sources and units
│   ├── pricing.py         # Bond cash flows, valuation and sensitivities
│   └── rates.py           # Fixed Income view of the shared rates snapshot
├── requirements.txt       # Python dependencies
└── README.md
```

Run the offline regression tests with `python -m unittest discover -s tests -v`. The data providers require internet access when running the app.

## Model conventions and limitations

- Fixed-rate, bullet bonds with regular coupons; no amortization, callable features, or embedded options.
- Coupon dates are anchored to maturity and are **not business-day adjusted**. No irregular stub coupons or holiday calendars.
- Accrual uses actual days within each coupon period; yields are nominal annual rates compounded at coupon frequency.
- Settlement is assumed to be **today** in the interface. On a coupon date, the coupon is treated as already paid.
- Rate shocks are parallel shifts to the **bond's entered YTM**, not independent curve or credit-spread shocks.
- P&L and DV01 are denominated in the same currency units as the entered face value; no FX, liquidity, carry, or transaction-cost modeling.
- The original Fixed Income sovereign board shows **monthly historical benchmarks**, which may be stale or unavailable. Spreads use only months available for both countries.

## Tech stack

**Python · Streamlit · JavaScript · SVG · Pandas · Plotly · Requests · ECB · FRED/OECD · yfinance**

## Roadmap

Potential future enhancements include portfolio-level aggregation, yield-curve-based valuation, additional bond conventions, and richer scenario analysis. These are **not yet implemented**.

---

*Finance Board is a personal learning and portfolio project focused on fixed income pricing, market data, and risk analytics.*
