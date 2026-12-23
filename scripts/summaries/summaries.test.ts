import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { toGlobeData } from "../../lib/globe-data";
import { Snapshot, SummariesFile, type MeetingSchedule, type SummaryDraft } from "../../lib/schema";
import { isSummaryOutdated } from "../../lib/summaries";
import { buildBrief } from "./brief";
import { countSentences, draftProblems, RELATIVE_DAY, linkProblems, normalizeUrl, unknownFigures } from "./checks";
import { readEvents } from "./claude";
import { factProblems, partsOf, type FactCheck } from "./factcheck";
import { checkNextMeeting, textHasDate } from "./meetings";

const BRIEF = `- Spot USD/BRL: 5.6520 (as of Dec 23, 2026)
- 1-month move: +6.12% vs USD since Nov 23, 2026: BRL STRENGTHENED
- Year-to-date move: \u22123.08% vs USD since Dec 31, 2025: BRL WEAKENED
- Policy rate: 13.75% (Selic target) (as of Dec 23, 2026)
- Last rate change in the data: cut of 25 bp on Sep 17, 2026
- Inflation target: 3% (range 1.5% to 4.5%)
- Spot USD/IDR: 18,430.40`;

describe("number check", () => {
  const ok = (t: string) => expect(unknownFigures(t, BRIEF), t).toEqual([]);
  const bad = (t: string, ...raw: string[]) => expect(unknownFigures(t, BRIEF), t).toEqual(raw);

  it("accepts snapshot numbers, rounded or with the sign dropped", () => {
    ok("The real gained 6.12% in a month, or about 6%, but is still down 3.1% this year.");
    ok("The Selic sits at 13.75%, after a 25 bp cut, a quarter-point move, near 5.65 per dollar.");
    ok("At 18,430 per dollar; the target is 3 percent.");
  });
  it("rejects numbers from anywhere else", () => {
    bad("Markets price a cut to 13.25% by March.", "13.25%");
    bad("The Fed hiked by a half-point.", "half-point");
    bad("A $40 billion package, and inflation at 4.6 percent.", "$40 billion", "4.6 percent");
    bad("It trades near 5.70 after a 50-basis-point cut.", "5.70", "50-basis-point");
    bad("Reserves are 350 tonnes.", "350");
  });
  it("does not round so loosely that a wrong number passes", () => {
    bad("The real gained 6.2% in a month.", "6.2%");
    bad("The Selic is 13.7%, or 13.8%, or 14%.", "13.7%", "13.8%", "14%");
  });
  it("ignores dates, years, tenors and small counts", () => {
    ok("On December 9, 2026, and again on 27 January 2027 (or Jan 26-27), the 10-year yield and 12-month forwards moved.");
    ok("A 7-2 vote, two cuts, the G20, Q4 2026, 2026-27 and the 2027 budget.");
    ok("It is the 30-day average of 2025's third quarter.");
  });
  it("a year-like number with a unit is still a figure", () => bad("Up 2026 points.", "2026 points"));
});

const good: SummaryDraft = {
  summary: "The real is having a strong month. High rates pull in carry money. That helps the currency hold its gains.",
  drivers: [
    { text: "The central bank held, so carry stays attractive.", sources: [{ title: "BCB", url: "https://www.bcb.gov.br/en/pressdetail/1" }] },
    { text: "Budget worries eased, which calmed foreign investors.", sources: [{ title: "Reuters", url: "https://www.reuters.com/a?utm_source=x" }] },
  ],
  watch_next: "The next decision on January 27, 2027.",
  desk_view: "High carry, with the budget as the key risk.",
  no_fresh_news: false,
  next_meeting: { status: "matches_snapshot", date: null, source_url: null },
};
const seen = new Set(["https://bcb.gov.br/en/pressdetail/1/", "https://www.reuters.com/a", "https://www.wsj.com/b", "https://en.wikipedia.org/wiki/Real"].map(normalizeUrl));

describe("draft checks", () => {
  it("passes a clean draft", () => expect(draftProblems(good, BRIEF, seen)).toEqual([]));
  it("flags a link Claude never saw, a WSJ-only driver and an unsuitable site", () => {
    const withUrl = (url: string) => ({ ...good, drivers: [{ ...good.drivers[0], sources: [{ title: "x", url }] }, good.drivers[1]] });
    expect(linkProblems(withUrl("https://www.reuters.com/made-up"), seen)[0]).toMatch(/not in your search results/);
    expect(linkProblems(withUrl("https://www.wsj.com/b"), seen)[0]).toMatch(/other than WSJ/);
    expect(linkProblems(withUrl("https://en.wikipedia.org/wiki/Real"), seen)[0]).toMatch(/not an acceptable source/);
    expect(linkProblems(withUrl("https://tradingeconomics.com/brazil/currency"), new Set([normalizeUrl("https://tradingeconomics.com/brazil/currency")]))[0]).toMatch(/not an acceptable source/);
    expect(linkProblems(withUrl("http://www.reuters.com/a"), seen)[0]).toMatch(/not an https/);
  });
  it("flags advice and the wrong length", () => {
    expect(draftProblems({ ...good, desk_view: "We recommend going long the real." }, BRIEF, seen)[0]).toMatch(/recommendation/);
    expect(draftProblems({ ...good, desk_view: "Stay long the real for carry." }, BRIEF, seen)[0]).toMatch(/recommendation/);
    expect(draftProblems({ ...good, summary: "One sentence. Two sentences." }, BRIEF, seen)[0]).toMatch(/2 sentences/);
  });
  it("flags words that go stale, like today or Tuesday", () => {
    expect(draftProblems({ ...good, watch_next: "The next decision is on Tuesday." }, BRIEF, seen)[0]).toMatch(/give the date/);
    expect(draftProblems({ ...good, desk_view: "Today's gain has no clear cause." }, BRIEF, seen)[0]).toMatch(/give the date/);
  });
  it("counts sentences around abbreviations and decimals", () => {
    expect(countSentences("The U.S. dollar fell vs. the euro on Dec. 9. The rate is 13.75% now. It held.")).toBe(3);
  });
});

describe("fact-check verdicts", () => {
  const all = (over: Partial<Record<string, FactCheck["claims"][number]["verdict"]>> = {}): FactCheck => ({ claims: partsOf(good).map((p) => ({ part: p.part, verdict: over[p.part] ?? "supported", problem: over[p.part] ? "the page says otherwise" : "" })) });
  it("passes only when every part was checked and supported", () => {
    expect(factProblems(all(), good)).toEqual({ problems: [], notes: [] });
    expect(factProblems({ claims: all().claims.slice(1) }, good).problems).toEqual(["driver 1: the fact-check skipped it"]);
  });
  it("sends back overstated, unsupported and contradicted claims, and only notes an unreadable page", () => {
    expect(factProblems(all({ "driver 2": "contradicted", summary: "overstated" }), good).problems).toEqual(["driver 2 is contradicted: the page says otherwise", "summary is overstated: the page says otherwise"]);
    expect(factProblems(all({ "driver 1": "unreadable" }), good)).toEqual({ problems: [], notes: ["driver 1: its pages couldn't be opened to double-check"] });
  });
});

describe("reading the CLI's event stream", () => {
  const line = (o: unknown) => JSON.stringify(o);
  const use = (id: string, name: string, input: unknown) => line({ type: "assistant", message: { model: "writer", content: [{ type: "tool_use", id, name, input }] } });
  const res = (id: string, content: unknown, is_error = false) => line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error }] } });
  it("collects pages from search results and successful fetches only", () => {
    const r = readEvents([
      "[notice] not json",
      use("a", "WebSearch", { query: "q" }),
      res("a", 'Links: [{"title":"A \\"b\\"","url":"https://a.com/1"},{"title":"C","url":"https://c.com/"}] see https://prose.com'),
      use("b", "WebFetch", { url: "https://ok.com/x" }),
      res("b", "page text"),
      use("c", "WebFetch", { url: "https://broken.com/x" }),
      res("c", "HTTP 404", true),
      use("d", "StructuredOutput", { hello: 1 }),
      line({ type: "result", subtype: "success", is_error: false }),
    ]);
    expect(r.pages.map((p) => p.url)).toEqual(["https://a.com/1", "https://c.com/", "https://ok.com/x"]);
    expect(r.pages[0].title).toBe('A "b"');
    expect(r).toMatchObject({ output: { hello: 1 }, model: "writer", searches: 1, fetches: 2 });
    expect(r.error).toBeUndefined();
  });
  it("recognizes a usage limit and an unfinished run", () => {
    expect(readEvents([line({ type: "result", subtype: "success", is_error: true, result: "You've hit your limit" })]).limitReached).toBe(true);
    expect(readEvents([]).error).toMatch(/stopped before finishing/);
  });
});

describe("next meeting check", () => {
  const schedule: MeetingSchedule = { currency: "NOK", central_bank: "Norges Bank", decisions: ["2026-11-05", "2027-01-21", "2027-03-18"], calendar_through: "2027-12-31", source_url: "https://www.norges-bank.no/cal", checked: "2026-12-22" };
  const url = "https://www.norges-bank.no/en/news/1";
  const run = (date: string | null, page: string, o: Partial<{ url: string; schedule: MeetingSchedule; status: "differs" | "not_found" }> = {}) =>
    checkNextMeeting({ status: o.status ?? "differs", date, source_url: o.url ?? url }, o.schedule ?? schedule, { today: "2026-12-23", bankUrl: "https://www.norges-bank.no/en/", seen: new Set([url, "https://news.com/x"].map(normalizeUrl)), fetchPage: async () => page });

  it("moves a date only when the bank's own page shows it", async () => {
    const r = await run("2027-01-28", "<p>Next decision: 28&nbsp;January 2027</p>");
    expect(r.kind).toBe("update");
    if (r.kind === "update") {
      expect(r.schedule.decisions).toEqual(["2026-11-05", "2027-01-28", "2027-03-18"]);
      expect(r.schedule.note).toContain(url);
    }
  });
  it("adds the first date of a new calendar and extends its coverage", async () => {
    const r = await run("2027-01-28", "January 28, 2027", { schedule: { ...schedule, decisions: ["2026-11-05"], calendar_through: "2026-12-31" } });
    expect(r).toMatchObject({ kind: "update", schedule: { decisions: ["2026-11-05", "2027-01-28"], calendar_through: "2027-01-28", source_url: url } });
  });
  it("leaves everything doubtful for a manual check", async () => {
    expect((await run("2027-01-28", "nothing here")).kind).toBe("check");
    expect((await run("2027-01-14", "Minutes 14 January 2027. Decision 21 January 2027.")).kind).toBe("check");
    expect((await run("2027-01-28", "28 January 2027", { url: "https://news.com/x" })).kind).toBe("check");
    expect((await run("2027-01-28", "28 January 2027", { url: "https://www.norges-bank.no/never-seen" })).kind).toBe("check");
    expect((await run("2026-11-28", "28 November 2026")).kind).toBe("check");
  });
  it("needs no change when the date is already on file", async () => {
    expect((await run("2027-01-21", "")).kind).toBe("ok");
    expect((await run(null, "", { status: "not_found" })).kind).toBe("not_found");
    // A bank with no published calendar never gets one from here.
    expect((await run("2027-01-28", "28 January 2027", { schedule: { ...schedule, decisions: [], calendar_through: null } })).kind).toBe("ok");
  });
  it("finds dates in the usual formats, with the year", () => {
    for (const t of ["January 26-27, 2027", "26–27 January 2027", "27 Jan 2027", "27 de enero de 2027", "27 de janeiro de 2027", "26-27 Januari 2027", "2027-01-27", "27.1.2027", "27/01/2027"]) expect(textHasDate(t, "2027-01-27"), t).toBe(true);
    for (const t of ["January 27", "27 January 2026", "2027-01-271", "127/01/2027", "January 7, 2027"]) expect(textHasDate(t, "2027-01-27"), t).toBe(false);
  });
});

describe("the data brief", () => {
  const g = toGlobeData(Snapshot.parse(JSON.parse(readFileSync("data/snapshot.json", "utf8"))));
  it("spells out each direction and never prints a raw null", () => {
    for (const c of g.currencies) {
      const b = buildBrief(c);
      expect(b).not.toMatch(/null|undefined|NaN/);
      const m = c.moves["1m"];
      if (m) expect(b).toMatch(new RegExp(`1-month move: .*${c.code} ${m > 0 ? "STRENGTHENED" : "WEAKENED"}`));
    }
  });
});

describe("staleness label", () => {
  const at = (d: string) => Date.parse(`${d}T12:00:00Z`);
  it("appears only after 7 days", () => {
    expect(isSummaryOutdated("2026-12-23", at("2026-12-30"))).toBe(false);
    expect(isSummaryOutdated("2026-12-23", at("2026-12-31"))).toBe(true);
  });
});

describe("data/summaries.json", () => {
  const file = SummariesFile.parse(JSON.parse(readFileSync("data/summaries.json", "utf8")));
  it("has valid, dated summaries with https sources", () => {
    for (const s of file.items) {
      expect(s.data_as_of <= s.as_of, s.code).toBe(true);
      expect(countSentences(s.summary), s.code).toBeGreaterThanOrEqual(3);
      expect(countSentences(s.summary), s.code).toBeLessThanOrEqual(5);
      for (const t of [s.summary, s.watch_next, s.desk_view ?? "", ...s.drivers.map((d) => d.text)]) expect(t, s.code).not.toMatch(RELATIVE_DAY);
    }
  });
});
