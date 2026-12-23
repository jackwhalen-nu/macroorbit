# MacroOrbit

An interactive 3D globe showing how exchange rates and interest rates connect across the G10 and 20 major emerging markets. [SPEC.md](SPEC.md) is the source of truth for what the app does.

**Status: Phase 1 (data pipeline) is done.** `npm run fetch-data` pulls every number for the 30 currencies and writes one validated file, `data/snapshot.json`. The globe (Phase 2), country panel (Phase 3), AI summaries (Phase 4) and $0 deployment (Phase 5) come next.

## Setup

You need Node.js 24 or newer (LTS), npm and git.

```bash
npm install
cp .env.local.example .env.local
```

Open `.env.local` and paste your free [FRED API key](https://fred.stlouisfed.org/docs/api/api_key.html) after `FRED_API_KEY=`. `.env.local` is ignored by git, so the key never gets committed.

Optional: for official same-day USD/CLP, register a free account with the [Banco Central de Chile API](https://si3.bcentral.cl/Siete/en/Siete/API) and fill in `BCCH_USER` and `BCCH_PASS`. Without them, CLP comes from the BIS (about a week behind).

## Commands

| Command | What it does |
| --- | --- |
| `npm run fetch-data` | Fetches everything, computes the derived numbers, validates with zod and writes `data/snapshot.json`. If validation fails, the last good snapshot is kept. Ends with a coverage report listing every stale and missing field. Takes about 1–5 minutes. |
| `npm run fetch-data -- --fresh` | Same, but ignores the local response cache. |
| `npm run check-data` | Prints a compact table (currency, spot, 1D %, policy rate, real rate, carry, 3M forward) to spot-check against a public source. |
| `npm run check-data -- BRL` | Every field for one currency, with its source link and as-of date. |
| `npm test` | Forward math, sign conventions, staleness rules, parsers, and schema checks on all data files. |
| `npm run dev` / `npm run build` | Next.js dev server / static build into `out/` (placeholder page until Phase 2). |

Dates are in **UTC**, so in the US evening "today" is already tomorrow. During development, raw API responses are cached in `.cache/` for 6 hours (set `MACROORBIT_CACHE_HOURS=0` to turn this off). The cache is always off in CI.

## How the numbers work

- **Every number has a value, an as-of date and a source,** or is `null` with a `missing_reason`. Nothing is made up or estimated.
- **Sign convention:** a positive move means the currency strengthened against USD. For USD/XXX pairs a rising quote is a negative move. EUR, GBP, AUD and NZD are quoted XXX/USD.
- **Real rate** = policy rate − latest CPI year-over-year. **Carry vs USD** = policy rate − US policy rate.
- **Theoretical forwards** (3M, 12M): `F = S × (1 + i_quote·t) / (1 + i_base·t)`, using policy rates, `t = days/360` (ACT/360 for every currency in v1). Forward points = (F − S) × 10,000 (× 100 for JPY pairs). Real forwards trade off market rates and can differ (cross-currency basis, onshore vs offshore for NDF currencies).
- **Staleness** (SPEC.md §6, with limits counted from each source's normal publishing delay):
  - Daily data stays valid for the source's normal delay + 5 business days.
  - Monthly data stays valid for its delay + 2 months.
  - Annual data stays valid until one release is missed.
  - Policy rates stay valid until the next scheduled decision. If a decision in `meetings.json` has passed but the source hasn't caught up, the rate is marked **stale**. If two have passed, it's dropped.
  - If a fetch fails, the last good value is kept and labelled stale until it passes its limit.

## Data sources

| Data | Source | Freshness | Notes |
| --- | --- | --- | --- |
| Spot + 1Y history (25 currencies) | [ECB euro reference rates](https://data.ecb.europa.eu/data/datasets/EXR), crossed via EUR/USD | Same day (~16:00 CET) | Free, cite the ECB |
| COP spot | [Superfinanciera TRM on datos.gov.co](https://www.datos.gov.co/Econom-a-y-Finanzas/Tasa-de-Cambio-Representativa-del-Mercado-TRM/32sa-8pi3) | Same day | Colombian open data |
| PEN spot | [BCRP statistics API](https://estadisticas.bcrp.gob.pe) | Previous business day | Free, cite the BCRP |
| TWD spot | [Fed H.10 via FRED](https://fred.stlouisfed.org/series/DEXTAUS) | Weekly release, a few days behind | FRED key |
| CLP spot | [BCCh API](https://si3.bcentral.cl/Siete/en/Siete/API) if configured, else [BIS](https://data.bis.org) | Same day / ~1 week | BCCh needs a free account |
| Spot fallback (all) | [BIS US dollar exchange rates](https://data.bis.org/topics/XRU) | ~1 week behind | Free, cite the BIS |
| Policy rates (fresh) | Fed via FRED, ECB, BoE, BoC, RBA, Riksbank, Norges Bank, SNB, BCB, NBP, BNM | Daily / at each decision | Each bank's own free API |
| Policy rates (others) | [BIS central bank policy rates](https://data.bis.org/topics/CBPOL) | ~1 week behind; India was 2 months behind on 2026-12-22 | China = 1-year Loan Prime Rate |
| Taiwan policy rate | Hand-maintained in `data/static/policy-rates-manual.json` from the CBC press release | Updated after each quarterly meeting | |
| CPI YoY (29) | [BIS consumer prices](https://data.bis.org/topics/CPI) | Monthly, 1–2 months behind national releases | |
| CPI YoY (Taiwan) | [DGBAS via data.gov.tw](https://data.gov.tw/en/datasets/6019) | Monthly | |
| GDP growth, current account | [IMF World Economic Outlook](https://www.imf.org/external/datamapper) | Annual (WEO in Apr and Oct); latest full year, may be IMF estimates | |
| 10Y yields | [FRED DGS10](https://fred.stlouisfed.org/series/DGS10) (US, daily), [ECB yield curve](https://data.ecb.europa.eu/data/datasets/YC) (euro area, daily), [OECD via FRED](https://fred.stlouisfed.org) (16 others, monthly) | | |
| Inflation targets, meeting dates, NDF flags | Hand-maintained in `data/static/` with official source links | Rarely | |

The full test results behind these choices are in [docs/coverage-matrix.md](docs/coverage-matrix.md). To change a source, edit [scripts/sources.ts](scripts/sources.ts).

## Known gaps

- **10Y yields: "No data" for 12 markets** (BRL, COP, PEN, TRY, CNY, INR, IDR, TWD, PHP, THB, MYR, SGD). No free source was found.
- **Singapore has no policy rate.** MAS steers the exchange rate, so its policy rate, carry and forwards are n/a.
- **No numeric inflation target** for Taiwan, Malaysia and Singapore, so "inflation vs target" shows "No target".
- **CLP spot is about a week behind** until the BCCh credentials are added.
- **17 policy rates come only from the BIS** (JPY, NZD, MXN, CLP, COP, PEN, ZAR, TRY, HUF, CZK, ILS, CNY, INR, IDR, KRW, PHP, THB) and show as stale for about a week after each decision.
- **CPI is 1–2 months behind** the national releases (BIS). For example, US CPI was at September on 2026-12-22 while the BLS had already published November.
- **Some calendars are incomplete** in `meetings.json` (CNY, SGD, IDR, PHP, PEN, COP after January, INR after March). Those banks fall back to the daily staleness rule.
- **Forward points use ×10,000 for every non-JPY pair,** as SPEC.md says. For high-number quotes (USD/IDR, USD/KRW, USD/CLP, USD/COP, USD/HUF) the markets quote points differently, so the point values there look large. The outright forwards are unaffected.

## Folders

```
data/snapshot.json        every number, written by npm run fetch-data (committed)
data/static/              hand-maintained: currencies, inflation targets, meetings, manual policy rates
scripts/fetch-data.ts     the pipeline
scripts/check-data.ts     spot-check table
scripts/sources.ts        which source serves which currency × field
scripts/providers/        one adapter per data source (DataProvider interface)
scripts/lib/              env loading, polite HTTP with cache, coverage report
lib/                      shared pure code: schemas, forwards, moves, staleness, dates (+ tests)
docs/                     coverage matrix from the Phase 1 source tests
app/, components/         Next.js site (placeholder until Phase 2)
```

## Keeping the hand-maintained files current

- **After a Taiwan CBC meeting:** add the decision to `data/static/policy-rates-manual.json`, with the press release link, and update `checked`.
- **When a central bank publishes its next calendar:** add the dates to `data/static/meetings.json`. Phase 4's `npm run summaries` will also check these.
- `npm test` validates every static file.
