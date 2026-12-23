# MacroOrbit data coverage matrix (Phase 1, Step 4)

Tested live on **2026-12-22** against every source in SPEC.md §6. Dates show the newest value each source had that day.
"⚠️" = covered but with a freshness problem; "❓" = gap, needs a pick; "—" = no free data found.

## Matrix (recommended source per cell)

| Ccy | Spot + 1Y history | Policy rate + last decision | CPI YoY | GDP growth / current acct | 10Y yield |
| --- | --- | --- | --- | --- | --- |
| USD | base | FRED (Fed target range) · Dec 22 | BIS · Sep | IMF WEO · 2025 | FRED DGS10 daily · Dec 21 |
| EUR | ECB · Dec 22 | ECB data API (deposit rate) · Dec 23 | BIS · Oct | IMF WEO (euro area) | ECB daily (all euro govts) · Dec 21 |
| JPY | ECB · Dec 22 | BIS · Dec 15 | BIS · Sep | IMF WEO | FRED/OECD monthly · Nov |
| GBP | ECB · Dec 22 | BoE database · Dec 21 | BIS · Oct | IMF WEO | FRED/OECD · Nov |
| CHF | ECB · Dec 22 | SNB data portal (series code to confirm) / BIS · Dec 15 | BIS · Oct | IMF WEO | FRED/OECD · Nov |
| CAD | ECB · Dec 22 | BoC Valet API · Dec 21 | BIS · Oct | IMF WEO | FRED/OECD · Nov |
| AUD | ECB · Dec 22 | RBA statistical tables / BIS · Dec 10 | BIS · Sep | IMF WEO | FRED/OECD · Nov |
| NZD | ECB · Dec 22 | BIS · Dec 11 | BIS · Sep | IMF WEO | FRED/OECD · Nov |
| SEK | ECB · Dec 22 | Riksbank API · Dec 22 | BIS · Oct | IMF WEO | FRED/OECD · Nov |
| NOK | ECB · Dec 22 | Norges Bank API · Dec 21 | BIS · Oct | IMF WEO | FRED/OECD · Nov |
| BRL | ECB · Dec 22 | BCB SGS API · Dec 22 | BIS · Oct | IMF WEO | — |
| MXN | ECB · Dec 22 | BIS · Dec 15 | BIS · Oct | IMF WEO | FRED/OECD · Nov |
| CLP | ❓ (see options) | BIS · Dec 15 ⚠️ misses the Dec 15 decision | BIS · Oct | IMF WEO | FRED/OECD · Nov |
| COP | datos.gov.co (official TRM) · Dec 23 | BIS · Dec 14 ⚠️ misses the Dec 18 decision | BIS · Oct | IMF WEO | — |
| PEN | BCRP API · Dec 21 | BIS · Dec 15 | BIS · Oct | IMF WEO | — |
| ZAR | ECB · Dec 22 | BIS · Dec 11 | BIS · Oct | IMF WEO | FRED/OECD · Nov |
| TRY | ECB · Dec 22 | BIS · Dec 4 | BIS · Oct | IMF WEO | — |
| PLN | ECB · Dec 22 | NBP rates file / BIS · Dec 15 | BIS · Oct | IMF WEO | FRED/OECD · Nov |
| HUF | ECB · Dec 22 | BIS · Dec 9 | BIS · Oct | IMF WEO | FRED/OECD · Nov |
| CZK | ECB · Dec 22 | BIS · Dec 14 | BIS · Oct | IMF WEO | FRED/OECD · Nov |
| ILS | ECB · Dec 22 | BIS · Nov 30 | BIS · Sep | IMF WEO | FRED/OECD · Nov |
| CNY | ECB · Dec 22 | BIS · Dec 15 (which rate BIS uses for China to confirm in Step 5) | BIS · Oct | IMF WEO | — |
| INR | ECB · Dec 22 | BIS · Oct 19 ⚠️ two months behind | BIS · Sep | IMF WEO | — |
| IDR | ECB · Dec 22 | BIS · Dec 15 ⚠️ misses the Dec 16 decision | BIS · Oct | IMF WEO | — |
| KRW | ECB · Dec 22 | BIS · Dec 7 | BIS · Oct | IMF WEO | FRED/OECD · Nov |
| TWD | FRED H.10 · Dec 18 | ❓ (not in BIS) | ❓ (not in BIS) | IMF WEO | — |
| PHP | ECB · Dec 22 | BIS · Dec 11 | BIS · Oct | IMF WEO | — |
| THB | ECB · Dec 22 | BIS · Dec 9 | BIS · Oct | IMF WEO | — |
| MYR | ECB · Dec 22 | BNM OpenAPI · latest decision Nov 5 | BIS · Oct | IMF WEO | — |
| SGD | ECB · Dec 22 | ❓ (MAS has no policy rate) | BIS · Sep | IMF WEO | — |

**Coverage before picks:** spot 28/29 (USD is the base) · policy rate 28/30 · CPI 29/30 · GDP and current account 30/30 · 10Y yield 18/30.

## Sources tested

| Source | What it covers for us | Freshness | Key? | Terms (short) |
| --- | --- | --- | --- | --- |
| ECB data API (data-api.ecb.europa.eu) | Spot for 26 currencies, ECB deposit rate, euro area 10Y | Same day (~16:00 CET) | No | Free reuse, cite the ECB |
| Frankfurter API | Mirror of the ECB rates rebased to USD (no TWD, CLP, COP, PEN) | Same day | No | Open source, fair use. Not needed if we call the ECB directly |
| FRED (St. Louis Fed) | Fed target range, H.10 FX (incl. TWD), US 10Y daily, OECD 10Y monthly | Daily; H.10 updates weekly (Mondays) | Yes (yours) | Free, cite FRED and the original source |
| BIS (stats.bis.org) | Policy rates (28/30), daily USD FX for all gaps, CPI YoY (29/30) | Policy and FX about 1 week behind; CPI 1–2 months behind | No | Free, cite the BIS |
| IMF DataMapper (WEO) | GDP growth and current account for all 30 incl. Taiwan and the euro area | Annual; WEO published Apr and Oct | No | Free, cite the IMF |
| datos.gov.co | Colombia's official TRM (Superfinanciera) | Same day (publishes next day's rate) | No | Colombian open data licence; cite the source |
| BCRP statistics API | Peru interbank USD/PEN | Previous business day | No | Free, cite the BCRP |
| Central banks' own APIs (BoE, BoC, RBA, Riksbank, Norges Bank, SNB, BCB, NBP, BNM) | Fresh policy rates for those banks | Daily or at each decision | No | Free public data, cite each bank |
| mindicador.cl | USD/CLP "dólar observado" (republished from the BCCh) | Same day | No | Free, **unofficial** third-party site, no guarantees |
| BCCh SIETE API | Official USD/CLP and Chile data | Same day | Free account needed | Free with registration; cite the BCCh |
| OECD SDMX API | CPI and quarterly GDP for OECD members and partners | — | No | Returned HTTP 500 on every call on 2026-12-22 |
| FRED OECD CPI series (CPALTT01…) | — | Stopped updating in spring 2025 | — | Not usable |
| MAS API (SORA) | Singapore overnight rate | — | Free key needed | HTTP 401 without a key |
| Taiwan DGBAS statistics API | Taiwan CPI | — | No | Answers, but needs the right query (to build in Step 5) |

## Gaps and options (recommendation first)

1. **CLP spot.** (a) BCCh SIETE API: official and same-day, but needs a free account and a second secret. (b) mindicador.cl: same-day and keyless, but an unofficial republisher. (c) BIS daily: official and keyless, but about a week behind, so it will often trip the 5-business-day staleness limit.
2. **TWD.** Spot: FRED H.10 (Fed, updated weekly) or BIS. Policy rate: (a) a hand-maintained entry in `data/static/` from the CBC press release (it changes only at the four scheduled meetings a year; the staleness rule flags it after each meeting until updated) or (b) "No data". CPI: (a) build a Taiwan DGBAS adapter in Step 5 or (b) "No data".
3. **SGD policy rate.** (a) None: MAS steers the exchange rate, so policy rate, carry and forwards show "n/a" with that explanation. (b) Use SORA as a proxy (needs a free MAS API key).
4. **Policy-rate freshness.** (a) BIS as the base for 28, plus direct official APIs for 11 banks, plus an automatic check that marks a rate stale when a scheduled decision has happened since the data's date. (b) BIS only: simplest, but about a week behind (it misses this week's ECB hike).
5. **10Y yields for 12 EMs.** (a) Show "No data" for now and revisit in Phase 6 (SPEC.md default). (b) Drop the overlay.
6. **GDP growth.** (a) IMF WEO annual for all 30 (latest full year). (b) Quarterly year-on-year from the OECD once its API works (about 25 countries).
7. **Staleness limits vs slow sources.** BIS and FRED H.10 update weekly and BIS CPI runs 1–2 months behind, so counting the SPEC.md §6 limits from the data's own date would blank good data before each update. Proposal: count each limit from when the source normally publishes (e.g. a weekly source gets a week plus 5 business days).

**Picks (confirmed 2026-12-22): the recommended option for all seven.**

1. CLP spot: BCCh SIETE API once you have a free account (credentials in `.env.local`). Until then, the BIS daily series is used and labelled.
2. TWD: spot from FRED H.10; policy rate from a hand-maintained `data/static/policy-rates-manual.json` entry (CBC press release); CPI from a Taiwan DGBAS adapter.
3. SGD: no policy rate. Policy rate, carry and forwards are n/a with the reason "MAS steers the exchange rate, not an interest rate".
4. Policy rates: BIS base, plus direct official APIs (Fed via FRED, ECB, BoE, BoC, RBA, Riksbank, Norges Bank, SNB, BCB, NBP, BNM), plus the scheduled-decision stale check using `meetings.json`.
5. 10Y yields: "No data" for the 12 EMs without a free source.
6. GDP growth and current account: IMF WEO annual, latest full year.
7. Staleness limits count from each source's normal publication lag (needs the SPEC.md §6 wording updated in the spec doc).
