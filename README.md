# MacroOrbit

An interactive 3D globe showing how exchange rates and interest rates connect across the G10 and 20 major emerging markets. [SPEC.md](SPEC.md) is the source of truth for what the app does.

**Status: Phases 1–3 are done.**
- **Phase 1 (data pipeline):** `npm run fetch-data` writes one validated file, `data/snapshot.json`.
- **Phase 2 (globe):** `npm run dev` shows the particle globe with all eight overlays, the legend, hover tooltips and the flat-map toggle.
- **Phase 3 (country panel):** click a country, or find it with ⌘K search, to fly there and open its full panel.

Still to come: AI summaries (Phase 4) and $0 deployment (Phase 5).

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
| `npm run fetch-data -- --force` | Writes the snapshot even if the safety brake trips (see below). |
| `npm run check-data` | Prints a compact table (currency, spot, 1D %, policy rate, real rate, carry, 3M forward) to spot-check against a public source. |
| `npm run check-data -- BRL` | Every field for one currency, with its source link and as-of date. |
| `npm test` | Forward math, sign conventions, staleness rules, parsers, and schema checks on all data files. |
| `npm run dev` | The site on http://localhost:3000 (the globe). |
| `npm run build` | Static build into `out/`: plain HTML/JS plus the globe files, ready for any static host. |
| `npm run build-globe` | Rebuilds the globe's dot grid from Natural Earth shapes into `public/globe/`. Only needed if the grid or shapes change; the output is committed. |

Dates are in **UTC**, so in the US evening "today" is already tomorrow. During development, raw API responses are cached in `.cache/` for 6 hours (set `MACROORBIT_CACHE_HOURS=0` to turn this off). The cache is always off in CI.

## How the numbers work

- **Every number has a value, an as-of date and a source,** or is `null` with a `missing_reason`. Nothing is made up or estimated.
- **Sign convention:** a positive move means the currency strengthened against USD. For USD/XXX pairs a rising quote is a negative move. EUR, GBP, AUD and NZD are quoted XXX/USD.
- **Real rate** = policy rate − latest CPI year-over-year. **Carry vs USD** = policy rate − US policy rate.
- **Theoretical forwards** (3M, 12M): `F = S × (1 + i_quote·t) / (1 + i_base·t)`, using policy rates, `t = days/360` (ACT/360 for every currency in v1). Forward points = (F − S) ÷ the pair's pip, the unit the market quotes points in: 0.0001 for most pairs; 0.001 for CZK, TWD and PHP; 0.01 for JPY, HUF, INR (paise) and THB; whole units for KRW, IDR, CLP and COP. So USD/IDR shows about +85 points (rupiah) rather than +850,000. The pips and their sources are in `data/static/currencies.json`. Real forwards trade off market rates and can differ (cross-currency basis, onshore vs offshore for NDF currencies).
- **Staleness** (SPEC.md §6, with limits counted from each source's normal publishing delay):
  - Daily data stays valid for the source's normal delay + 5 business days.
  - Monthly data stays valid for its delay + 2 months.
  - Annual data stays valid until one release is missed.
  - Policy rates stay valid until the next scheduled decision. If a decision in `meetings.json` has passed but the source hasn't caught up, the rate is marked **stale**. If two have passed, it's dropped.
  - If a fetch fails, the last good value is kept and labelled stale until it passes its limit.
- **Safety brake:** if a run would leave clearly more gaps than the last good snapshot (more than 8 extra missing values, e.g. during a source outage), `fetch-data` doesn't overwrite it and exits with an error. Older snapshots are upgraded to the current shape before being used for fallbacks, so a schema change can't switch fallbacks off.

## The globe (Phase 2)

- **Particle globe:** about 47,000 land dots on a 0.5° grid, plus faint ocean dots, all drawn in one GPU pass with custom shaders (soft additive glow).
  - The dots assemble on load, rotate slowly, and pause on hover or drag; rotation resumes after 10 s idle.
  - It morphs smoothly into an equirectangular flat map.
  - Small covered countries (Singapore, Malta, Luxembourg, Cyprus…) get a minimum 14-dot cluster.
  - Reduced-motion settings turn off the assembly, rotation and morphing.
- **Eight overlays** (SPEC.md §4). Color meaning is the same on every overlay:
  - the theme's **positive pole** = good for the currency (stronger, more carry, higher real rate, surplus, a hike);
  - the **negative pole** = bad for it (weaker, inflation above target, a cut);
  - **gray** = about zero or a hold.
- **Scales** are capped at the 90th percentile, so outliers like TRY's 36% policy rate don't wash out everyone else. The legend lists the capped currencies, and the tooltip always shows the raw value.
- **No data vs not covered:**
  - A covered country with no value shows hollow rings, so it's never confused with zero.
  - Countries MacroOrbit doesn't cover are dim gray dots.
- **Seven color themes:**
  - Each has a single-hue sequential ramp and a two-hue diverging ramp with a gray midpoint.
  - All were generated in OKLCH and checked for color-blind safety against the canvas (protan/deutan ΔE ≥ 8, normal-vision ΔE ≥ 15).
  - Mono is lightness-only.
- **Performance:** about 4.7 ms per frame at 2048×1536, so 60 fps has plenty of headroom. Phones get a lighter dot density.
- **Not yet built:** the Overlays / Countries / Sources / About pages.

## The country panel (Phase 3)

**Opening it:**
- **Click a covered country.** The camera flies to it (on the globe or the flat map), every other country dims, and the panel opens in place of the settings panel.
- **Or use search.** ⌘K / Ctrl+K searches every covered currency and country, including all 21 euro area members.
- **To close it,** click empty space, the ocean or an uncovered country, or press Esc. A drag never counts as a click.

**The panel follows SPEC.md §5, in order:**
1. **Header:** country, currency, pair as quoted, and the NDF tag (CNY gets its own onshore/offshore note).
2. **Spot:**
   - the level and its date, plus 1D / 1M / YTD moves with +/− and an arrow;
   - a 1-year sparkline with a hover crosshair, captioned with which way is stronger, e.g. "USD/BRL, rising line = BRL weaker".
3. **Rates:** central bank, policy rate (with a stale tag and reason where needed), last decision with its size in bp, and next meeting.
4. **Carry and forwards:** the rate differential vs USD, and 3M / 12M theoretical outright forwards with forward points, labelled "Theoretical, from policy rates" and with a one-line caveat.
5. **Macro snapshot:** CPI vs target, inflation gap, real rate, GDP growth, current account and 10Y yield.
6. **What's driving it:** a placeholder until Phase 4.
7. **On deck:** next central bank meeting and next CPI release.
8. **Data footer:** the source (linked) and as-of date for every number.

**The CPI release calendar** is `data/static/cpi-calendar.json`, taken from official statistics-office calendars. 22 of 30 countries have dates. The rest (PLN, CLP, COP, CNY, INR, IDR, PHP, THB) say why: a 2027 calendar not published yet, a site that blocks automated reads, or a PDF-only calendar.

**The NDF list** (SPEC.md §3) was verified on 2026-12-23 against BIS (Quarterly Review, Triennial Survey 2025), central bank and EMTA sources: no changes. Each currency's `ndf_source` in `data/static/currencies.json` records the evidence. Watch KRW, where an offshore won settlement network is due in Jan 2027.

`lib/panel.ts` builds the panel as plain data. Tests check that all 30 currencies get a complete panel matching the snapshot.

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
- **The "What's driving it" summaries** arrive in Phase 4.
- **Some forward-point pips are less certain.**
  - **Confirmed** against a trading venue's published spec: CZK, THB, JPY, HUF and TRY.
  - **Market convention, not yet checked against a published source:** KRW, IDR, CLP, COP and INR.
  - **Medium-low confidence:** TWD (0.001).
  - **Unconfirmed:** PHP (0.001; dealers may also quote in centavos).

  A desk can confirm these. Changing one is a one-line edit in `data/static/currencies.json`, then `npm run fetch-data`.

## Folders

```
data/snapshot.json        every number, written by npm run fetch-data (committed)
data/static/              hand-maintained: currencies, inflation targets, meetings, CPI calendar, manual policy rates
scripts/fetch-data.ts     the pipeline
scripts/check-data.ts     spot-check table
scripts/sources.ts        which source serves which currency × field
scripts/providers/        one adapter per data source (DataProvider interface)
scripts/lib/              env loading, polite HTTP with cache, coverage report
lib/                      shared pure code: schemas, forwards, moves, staleness, dates,
                          overlays, color scales, themes, globe data (+ tests)
components/Globe/         three.js scene, shaders, geometry loader, tooltip
components/CountryPanel/  country panel and 1-year sparkline
components/OverlayBar/    bottom legend strip (region chips + color scale)
components/Settings/      right-hand settings panel
components/Sidebar/       wordmark and freshness bars
public/globe/             prebuilt dot grid, country list and borders (npm run build-globe)
scripts/build-globe.ts    builds public/globe from Natural Earth (public domain)
docs/                     coverage matrix from the Phase 1 source tests
app/                      Next.js page: validates the snapshot at build time, renders the globe
```

## Keeping the hand-maintained files current

- **After a Taiwan CBC meeting:** add the decision to `data/static/policy-rates-manual.json`, with the press release link, and update `checked`.
- **When a central bank publishes its next calendar:** add the dates to `data/static/meetings.json`. Phase 4's `npm run summaries` will also check these.
- **When a statistics office publishes its 2027 calendar:** add the CPI dates to `data/static/cpi-calendar.json`. The panel shows the next one on or after the snapshot date.
- `npm test` validates every static file.
