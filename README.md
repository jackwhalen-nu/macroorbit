# MacroOrbit

**Live site: [macroorbit.vercel.app](https://macroorbit.vercel.app)**

An interactive 3D globe showing how exchange rates and interest rates connect across the G10 and 20 major emerging markets. It runs at $0: free data, free hosting, and AI summaries written on the author's own Claude Code login.

Mentions of "SPEC.md §…" here and in the code refer to the project's design spec, which isn't part of this repository.

**Status: Phases 1–7 are done.**
- **Phase 1 (data pipeline):** `npm run fetch-data` writes one validated file, `data/snapshot.json`.
- **Phase 2 (globe):** `npm run dev` shows the particle globe with all eight overlays, the legend, hover tooltips and the flat-map toggle.
- **Phase 3 (country panel):** click a country, or find it with ⌘K search, to fly there and open its full panel.
- **Phase 4 (AI summaries):** `npm run summaries` writes each currency's sourced "What's driving it" with your own Claude Code login.
- **Phase 5 (hosting):** the site is on Vercel's free plan, and a GitHub Actions job refreshes the numbers every weekday.
- **Phase 6 (extras):** a forward calculator, a two-currency comparison, and a shareable address for every country.
- **Phase 7 (time slider):** **Past year** on the globe replays the last 12 months.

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
| `npm run summaries` | Writes the "What's driving it" summary for all 30 currencies into `data/summaries.json`, checks them, prints a report, commits and uploads to GitHub. Takes about 10 minutes. Needs [Claude Code](https://claude.com/claude-code) installed and logged in. |
| `npm run summaries -- BRL JPY` | Only these currencies. |
| `npm run summaries -- --resume` | Only currencies without a summary from today, e.g. after a usage-limit stop. Add `--no-commit` to skip the git commit. |
| `npm test` | Forward math, sign conventions, staleness rules, parsers, the summary checks, and schema checks on all data files. |
| `npm run dev` | The site on http://localhost:3000 (the globe). |
| `npm run build` | Static build into `out/`: plain HTML/JS plus the globe files, ready for any static host. |
| `npm run build-globe` | Rebuilds the globe's dot grid from Natural Earth shapes into `public/globe/`. Only needed if the grid or shapes change; the output is committed. |
| `npm run build-images` | Redraws the browser tab icon and the link preview picture (`app/` and `public/link-preview.jpg`), from the same dots and colors as the globe. Only needed to change how they look; the output is committed. |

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
- **Not yet built:** the Overlays / Countries / Sources pages.

## The country panel (Phase 3)

**Opening it:**
- **Click a covered country.** The camera flies to it (on the globe or the flat map), every other country dims, and the panel opens in place of the settings panel.
- **Or use search.** ⌘K / Ctrl+K searches every covered currency and country, including all 21 euro area members. On a phone, tap the search button at the top; the "last updated" bars are there too.
- **To close it,** click empty space, the ocean or an uncovered country, or press Esc. A drag never counts as a click.

**The panel follows SPEC.md §5, in order:**
1. **Header:** country, currency, pair as quoted, and the NDF tag (CNY gets its own onshore/offshore note).
2. **Spot:**
   - the level and its date, plus 1D / 1M / YTD moves with +/− and an arrow;
   - a 1-year sparkline with a hover crosshair, captioned with which way is stronger, e.g. "USD/BRL, rising line = BRL weaker".
3. **Rates:** central bank, policy rate (with a stale tag and reason where needed), last decision with its size in bp, and next meeting.
4. **Carry and forwards:** the rate differential vs USD, and 3M / 12M theoretical outright forwards with forward points, labelled "Theoretical, from policy rates" and with a one-line caveat.
5. **Macro snapshot:** CPI vs target, inflation gap, real rate, GDP growth, current account and 10Y yield.
6. **What's driving it:** the AI summary (Phase 4, below).
7. **On deck:** next central bank meeting and next CPI release.
8. **Data footer:** the source (linked) and as-of date for every number.

**The CPI release calendar** is `data/static/cpi-calendar.json`, taken from official statistics-office calendars. 22 of 30 countries have dates. The rest (PLN, CLP, COP, CNY, INR, IDR, PHP, THB) say why: a 2027 calendar not published yet, a site that blocks automated reads, or a PDF-only calendar.

**The NDF list** (SPEC.md §3) was verified on 2026-12-23 against BIS (Quarterly Review, Triennial Survey 2025), central bank and EMTA sources: no changes. Each currency's `ndf_source` in `data/static/currencies.json` records the evidence. Watch KRW, where an offshore won settlement network is due in Jan 2027.

`lib/panel.ts` builds the panel as plain data. Tests check that all 30 currencies get a complete panel matching the snapshot.

## AI summaries (Phase 4)

`npm run summaries` runs on your Mac, not on the website. Run it about twice a week. It first downloads the latest numbers from GitHub, so the summaries always match the live site, and uploads the result at the end.

**What it does, per currency:**
1. Turns that currency's snapshot numbers into a short plain-text brief, with each direction in words ("BRL STRENGTHENED").
2. Makes one headless Claude Code call that can only search the web and read web pages. It can't see your files, settings, connectors or API keys, and it always uses your Claude Code login, never a paid API key.
3. Runs the automatic checks (below).
4. Has a second Claude call open the cited pages and fact-check every part of the draft against them.
5. Sends a draft with problems back to be fixed, up to twice. If it still fails, the previous summary stays and the report says why.

**The automatic checks** (`scripts/summaries/checks.ts`):
- **Numbers:** every level, rate, percentage and amount must be in that currency's snapshot. Rounding is allowed, except for policy rates. A number from an article is rejected.
- **Links:** every link must be a page that appeared in that run's searches, and must not be a dead link. Wikipedia, forums, brokers and live quote pages don't count. A driver can't rest on WSJ or Bloomberg alone.
- **Wording:** 3–5 sentences, 2–4 drivers, no words that go stale ("today", "Tuesday"), and nothing that reads as a buy or sell call.

**Meeting dates:** Claude also looks up each central bank's next decision date. `data/static/meetings.json` changes only if the date is on the bank's own website and the script finds it on that page itself. Anything less is listed under "to check by hand".

**Freshness:** the panel shows "Updated <date>", and adds an amber "May be out of date" once a summary is more than 7 days old when someone views it. The sidebar counts how many are.

**Usage limits:** a full run used about a quarter to a third of the 5-hour Claude Code limit on 2026-12-23. The script stops starting new summaries once your Claude Code 5-hour usage reaches 85%, saves what it has, and tells you when to run `--resume`.

**Settings** (optional, in `.env.local`): the model, the effort level and the usage cap. `NEXT_PUBLIC_DESK_VIEW=0` hides the "Desk view" line. The prompt is in `scripts/summaries/prompt.ts`; raw logs of the last run are in `.cache/summaries/`.

## The forward calculator (Phase 6)

`/calculator` works out a theoretical forward for any of the 29 pairs. It starts from the snapshot's spot and policy rates, and the visitor can change the spot, either interest rate, the date (up to a year out) and each side's day count (360 or 365).

- **Same math as the country panel.** `lib/calculator.ts` extends `lib/forwards.ts`, and a test checks that with nothing changed it gives the panel's 3M and 12M forwards for every pair.
- **It shows** the forward, points in the market's convention, the gap from spot (also per year), a chart and table out to 12 months, the break-even and the working. Once something is changed, it compares the result with the site's own numbers.
- **Stale inputs stay labelled** until they are replaced. Singapore has no policy rate, so the visitor types one.
- **Links:** `/calculator?pair=JPY` opens a pair directly. Each country panel links to its own.

## Comparing two currencies (Phase 6)

`/compare` puts any two of the 30 currencies side by side.

- **It shows** the exchange rate between them with 3M and 12M theoretical forwards, four plain-English points (rate gap, rate after inflation, break-even, past year), both currencies against the dollar over the past year, and a table with the gap between them.
- **Same numbers as the country panel.** The table is built from `lib/panel.ts`. The rate between the two goes through the dollar (`lib/compare.ts`), and tests check that against the dollar it gives the panel's own forwards, and that every pair tells the same story from both sides.
- **The past year** runs from the first to the last day both currencies have, so a currency with an older rate (CLP) shortens the chart rather than skewing it.
- **Small rates** are shown per 100, 1,000 or 10,000 units, such as "10,000 IDR = 0.4253 GBP".
- **Links:** `/compare?a=BRL&b=MXN` opens a pair. With only one currency, it is paired with the first other currency of its region. Each country panel links to its own.

## Country links (Phase 6)

Every covered country, and the euro area, has its own address: `/brazil`, `/germany`, `/euro-area`. Opening one starts the globe on that country with its panel open.

- **The address follows the globe.** Opening or closing a country changes the address and the tab title, so the address bar can always be shared. The panel's **Copy link** button copies it. Browsing countries adds no history entries, so Back leaves the globe in one step.
- **Link previews name the country** but show no figures, because other sites keep old previews for days.
- **Near misses work.** `/BRL`, `/Brazil` and `/usa` go to the right country. Anything else gets a "no page here" screen (`app/not-found.tsx`).
- **How it is built:** `lib/places.ts` turns each country's name on the map into its address, and `app/[country]/page.tsx` builds one page per place. A new country in `data/static/currencies.json` gets its page automatically.

## The time slider (Phase 7)

**Past year**, above the region chips, opens a slider over the last 12 months. Drag it to any trading day, or press play to step through the year a week at a time (about 20 seconds).

- **Three overlays move:** policy rate, carry vs USD, and currency move (1D, 1M or YTD as of that day). The others don't have a year of history on file, so they stay on the latest numbers, and the bar says so.
- **Everything on the globe follows the date:** colors, value labels, hover boxes, region ranges and the carry arcs. An open country panel keeps the latest numbers and says which date the globe is showing.
- **One color scale for the whole year,** so a color means the same rate or move on every date.
- **Gaps stay gaps.** With no rate on file for a date, or no quote in the 10 days before it, the country shows "No data" and the reason. Policy rates count from the day they took effect.
- **The last stop is the live snapshot.** A test checks that rebuilding the last day from the saved history gives the live numbers for every currency.
- **How it works:** `lib/past.ts` rebuilds each currency for a date. The history is in `data/snapshot.json`: a year of daily rates (`history_1y`, plus the few weeks before it in `history_prior`), last year-end's quotes (`year_end_quotes`), and each policy-rate change (`policy_rate.history_1y`).
- **Known correction:** the BIS shows Hungary's June 2026 cut to 6.00% a few days late. `corrections` in `data/static/policy-rates-manual.json` fixes those days, with the central bank's own file as the source.

## The About page

`/about` explains what MacroOrbit is, how the theoretical forwards are calculated, where the numbers come from and what to watch for. It is built from `data/snapshot.json` each time the site is built, so the worked example and the source list always match the numbers on the globe (`lib/about.ts`, tested in `lib/about.test.ts`). The author's links are at the top of [app/about/page.tsx](app/about/page.tsx).

## Updates and hosting (Phase 5)

| What | How | When |
| --- | --- | --- |
| **Numbers** | GitHub Actions runs [`.github/workflows/daily-data.yml`](.github/workflows/daily-data.yml): `npm run fetch-data`, then the tests, then a commit if anything changed. | Automatic, Monday to Friday. Scheduled for 17:23 UTC, with backups at 19:47, 21:37 and 23:11, because GitHub can start a job hours late or skip it. |
| **Site** | Vercel's free Hobby plan rebuilds the static site after every commit. | Automatic, a few minutes after each commit |
| **AI summaries** | `npm run summaries` on the author's computer | By hand, about twice a week |

- **If a refresh fails,** nothing is committed, the site keeps the last good numbers, and GitHub emails the repo owner.
- **To refresh right now:** on GitHub, open Actions > Daily data > Run workflow. It saves only if a number changed, unless you tick "Save even if no number changed".
- **Secrets:** the only one needed is `FRED_API_KEY`, stored in GitHub under Settings > Secrets and variables > Actions. `BCCH_USER` and `BCCH_PASS` are optional. Vercel needs none, because the site is built from the committed files.
- **Before editing the code by hand,** run `git pull` first, because the weekday job also commits.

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
| Policy rates (others) | [BIS central bank policy rates](https://data.bis.org/topics/CBPOL) | A few days to a week behind; India was 2 months behind on 2026-12-24 | China = 1-year Loan Prime Rate. |
| Taiwan policy rate | Hand-maintained in `data/static/policy-rates-manual.json` from the CBC press releases | Updated after each quarterly meeting | |
| CPI YoY (29) | [BIS consumer prices](https://data.bis.org/topics/CPI) | Monthly, 1–2 months behind national releases | |
| CPI YoY (Taiwan) | [DGBAS via data.gov.tw](https://data.gov.tw/en/datasets/6019) | Monthly | |
| GDP growth, current account | [IMF World Economic Outlook](https://www.imf.org/external/datamapper) | Annual (WEO in Apr and Oct); latest full year, may be IMF estimates | |
| 10Y yields | [FRED DGS10](https://fred.stlouisfed.org/series/DGS10) (US, daily), [ECB yield curve](https://data.ecb.europa.eu/data/datasets/YC) (euro area, daily), [OECD via FRED](https://fred.stlouisfed.org) (16 others, monthly) | | |
| Inflation targets, meeting dates, NDF flags | Hand-maintained in `data/static/` with official source links | Rarely | |

**When the BIS API is down,** policy rates, exchange rates and inflation come from its [download files](https://data.bis.org/bulkdownload) instead: the same data on a different server. The files can be a few days older than the API. On 2026-12-28 they matched the numbers the API had given earlier: all 29 inflation figures and all 251 shared days of USD/CLP.

The full test results behind these choices are in [docs/coverage-matrix.md](docs/coverage-matrix.md). To change a source, edit [scripts/sources.ts](scripts/sources.ts).

## Known gaps

- **10Y yields: "No data" for 12 markets** (BRL, COP, PEN, TRY, CNY, INR, IDR, TWD, PHP, THB, MYR, SGD). No free source was found.
- **Singapore has no policy rate.** MAS steers the exchange rate, so its policy rate, carry and forwards are n/a.
- **No numeric inflation target** for Taiwan, Malaysia and Singapore, so "inflation vs target" shows "No target".
- **CLP spot is about a week behind** until the BCCh credentials are added.
- **17 policy rates come only from the BIS** (JPY, NZD, MXN, CLP, COP, PEN, ZAR, TRY, HUF, CZK, ILS, CNY, INR, IDR, KRW, PHP, THB) and can show as stale for up to about a week after each decision.
- **CPI is 1–2 months behind** the national releases (BIS). How far behind varies by country.
- **Some calendars are incomplete** in `meetings.json` (CNY, SGD, PHP, PEN, COP after January, INR after March). Those banks fall back to the daily staleness rule.
- **AI summaries can still be wrong.** The checks catch invented numbers and fake links, and the fact-check catches most claims that go beyond their source, but that second reader is an AI too. The panel says so, and links every driver so readers can check.
- **Some forward-point pips are less certain.**
  - **Confirmed** against a trading venue's published spec: CZK, THB, JPY, HUF and TRY.
  - **Market convention, not yet checked against a published source:** KRW, IDR, CLP, COP and INR.
  - **Medium-low confidence:** TWD (0.001).
  - **Unconfirmed:** PHP (0.001; dealers may also quote in centavos).

  A desk can confirm these. Changing one is a one-line edit in `data/static/currencies.json`, then `npm run fetch-data`.

## Folders

```
data/snapshot.json        every number, written by npm run fetch-data (committed)
data/summaries.json       AI summaries, written by npm run summaries (committed)
data/static/              hand-maintained: currencies, inflation targets, meetings, CPI calendar, manual policy rates
scripts/fetch-data.ts     the pipeline
scripts/check-data.ts     spot-check table
scripts/summaries.ts      the AI summaries command; scripts/summaries/ has its prompt, checks and CLI runner
scripts/sources.ts        which source serves which currency × field
scripts/providers/        one adapter per data source (DataProvider interface)
scripts/lib/              env loading, polite HTTP with cache, zip reader, coverage report, GitHub sync
.github/workflows/        the weekday data refresh
lib/                      shared pure code: schemas, forwards, moves, staleness, dates,
                          overlays, color scales, themes, globe data (+ tests)
components/Globe/         three.js scene, shaders, geometry loader, tooltip
components/CountryPanel/  country panel and 1-year sparkline
components/OverlayBar/    bottom legend strip (region chips + color scale)
components/TimeSlider/    the "Past year" slider
components/Settings/      right-hand settings panel
components/Calculator/    forward calculator and its chart
components/Compare/       two-currency comparison and its chart
components/Sidebar/       wordmark, search, page links and freshness bars (a top bar on phones)
public/globe/             prebuilt dot grid, country list and borders (npm run build-globe)
scripts/build-globe.ts    builds public/globe from Natural Earth (public domain)
scripts/build-images.ts   draws the tab icon and the link preview picture
docs/                     coverage matrix from the Phase 1 source tests
app/                      Next.js pages: the globe, app/[country]/ (the same globe, opened on a country), app/compare/, app/calculator/ and app/about/. All validate the snapshot and summaries at build time
```

## Keeping the hand-maintained files current

- **After a Taiwan CBC meeting:** add the decision to `data/static/policy-rates-manual.json`, with the press release link, and update `checked`. Keep the past year's decisions: the time slider uses them.
- **When a central bank publishes its next calendar:** add the dates to `data/static/meetings.json`. `npm run summaries` checks the next date for each bank and tells you what changed.
- **When a statistics office publishes its 2027 calendar:** add the CPI dates to `data/static/cpi-calendar.json`. The panel shows the next one on or after the snapshot date.
- `npm test` validates every static file.
