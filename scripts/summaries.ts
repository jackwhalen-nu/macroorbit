/**
 * npm run summaries [-- BRL JPY] [-- --resume] [-- --no-commit]
 *
 * Writes the "What's driving it" summaries with your local Claude Code login: no API key, no cost
 * beyond the seat's normal usage. One headless Claude call per currency gets that currency's
 * snapshot numbers, searches the news and returns JSON. Every draft must then pass:
 *  - the automatic checks in scripts/summaries/checks.ts (numbers only from the snapshot, links
 *    really seen, no buy/sell calls), and
 *  - a fact-check by a second Claude call that opens the cited pages (scripts/summaries/factcheck.ts).
 * A draft that fails is sent back with the problems, up to twice. If it still fails, the previous
 * summary stays.
 *
 *   BRL JPY       only these currencies
 *   --resume      only currencies without a summary from today (e.g. after a usage-limit stop)
 *   --no-commit   don't commit the result to git
 *
 * Optional settings (.env.local): MACROORBIT_SUMMARY_MODEL, MACROORBIT_SUMMARY_EFFORT,
 * MACROORBIT_SUMMARY_MAX_USAGE (stop at this share of the 5-hour limit; default 0.85).
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { todayUtc } from "../lib/dates";
import { fmtDate } from "../lib/format";
import { toGlobeData, type GCurrency } from "../lib/globe-data";
import { CpiCalendarFile, CurrenciesFile, MeetingsFile, Snapshot, SummariesFile, SummaryDraft, SummaryItem, nextCpiRelease } from "../lib/schema";
import { env, loadEnv } from "./lib/env";
import { gitIn, hasGitHub, pullLatest, push } from "./lib/github";
import { getText, HttpError } from "./lib/http";
import { buildBrief } from "./summaries/brief";
import { draftProblems, normalizeUrl } from "./summaries/checks";
import { ClaudeError, runClaude, seat, type Page } from "./summaries/claude";
import { buildFactCheckPrompt, FactCheck, FACTCHECK_SYSTEM, factProblems } from "./summaries/factcheck";
import { checkNextMeeting } from "./summaries/meetings";
import { buildPrompt, buildRepairPrompt, SYSTEM_PROMPT } from "./summaries/prompt";

const ROOT = process.cwd();
const SUMMARIES_PATH = join(ROOT, "data", "summaries.json");
const MEETINGS_PATH = join(ROOT, "data", "static", "meetings.json");
const LOG_DIR = join(ROOT, ".cache", "summaries");
const readJson = (p: string) => JSON.parse(readFileSync(p, "utf8")) as unknown;
const writeAtomic = (path: string, text: string) => {
  writeFileSync(`${path}.tmp`, text);
  renameSync(`${path}.tmp`, path);
};

loadEnv(ROOT);
const MODEL = env("MACROORBIT_SUMMARY_MODEL") ?? "claude-opus-5-6";
const EFFORT = env("MACROORBIT_SUMMARY_EFFORT") ?? "medium";
const MAX_USAGE = Number(env("MACROORBIT_SUMMARY_MAX_USAGE") ?? 0.85);
const PARALLEL = 8;
const TIMEOUT_MS = 8 * 60_000;
const MAX_FIXES = 2;
const today = process.env.MACROORBIT_TODAY ?? todayUtc();

// ---------------------------------------------------------------------------
// Latest numbers from GitHub, so the summaries match the live site
// ---------------------------------------------------------------------------
let onGitHub = false;
try {
  const r = pullLatest(ROOT);
  onGitHub = r.connected;
  if (r.connected) console.log("Up to date with GitHub: using the same numbers as the live site.");
  if (r.replacedLocalSnapshot) console.log("  Your own unpublished data/snapshot.json was replaced (copy kept in .cache/snapshot-local.json).");
} catch (e) {
  console.error(`${e instanceof Error ? e.message : String(e)}\nNothing was written.`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------
const snapshot = Snapshot.parse(readJson(join(ROOT, "data", "snapshot.json")));
const currencies = toGlobeData(snapshot).currencies;
const bankUrl = new Map(CurrenciesFile.parse(readJson(join(ROOT, "data/static/currencies.json"))).currencies.map((c) => [c.code, c.central_bank.url]));
const cpiCalendar = new Map(CpiCalendarFile.parse(readJson(join(ROOT, "data/static/cpi-calendar.json"))).calendar.map((r) => [r.currency as string, r]));
const meetingsFile = MeetingsFile.parse(readJson(MEETINGS_PATH));
const saved: SummariesFile = existsSync(SUMMARIES_PATH) ? SummariesFile.parse(readJson(SUMMARIES_PATH)) : { generated_at_utc: null, engine: "claude-cli", items: [] };

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const picked = args.filter((a) => !a.startsWith("--")).map((a) => a.toUpperCase());
const unknown = [...picked.filter((p) => !currencies.some((c) => c.code === p)), ...[...flags].filter((f) => !["--resume", "--no-commit"].includes(f))];
if (unknown.length) {
  console.error(`Not recognized: ${unknown.join(", ")}. Use currency codes (${currencies.map((c) => c.code).join(" ")}), --resume or --no-commit.`);
  process.exit(1);
}
const todo = currencies.filter((c) => (!picked.length || picked.includes(c.code)) && !(flags.has("--resume") && saved.items.some((i) => i.code === c.code && i.as_of === today)));

const jsonSchema = (s: z.ZodType) => {
  const { $schema: _dialect, ...schema } = z.toJSONSchema(s);
  void _dialect;
  return schema;
};
const DRAFT_SCHEMA = jsonSchema(SummaryDraft);
const FACTCHECK_SCHEMA = jsonSchema(FactCheck);

// ---------------------------------------------------------------------------
// One currency
// ---------------------------------------------------------------------------
interface Outcome {
  code: string;
  status: "ok" | "failed" | "skipped";
  detail: string;
  noNews?: boolean;
  meeting?: string;
  meetingNeedsLook?: boolean;
}

/** Links that are definitely dead. A site that merely blocks scripts doesn't count. */
async function deadLinks(d: SummaryDraft): Promise<string[]> {
  const urls = [...new Set(d.drivers.flatMap((x) => x.sources.map((s) => s.url)))].filter((u) => u.startsWith("https://"));
  const dead = await Promise.all(
    urls.map(async (u) => {
      try {
        const r = await fetch(u, { headers: { "User-Agent": "MacroOrbit/0.1 (non-commercial portfolio project)" }, signal: AbortSignal.timeout(15_000) });
        await r.body?.cancel();
        return r.status === 404 || r.status === 410 ? u : null;
      } catch {
        return null;
      }
    }),
  );
  return dead.filter((u): u is string => !!u).map((u) => `${u} no longer exists (HTTP 404); cite another page`);
}

async function summarize(c: GCurrency): Promise<Outcome> {
  const cal = cpiCalendar.get(c.code);
  const next = cal ? nextCpiRelease(cal, today) : null;
  const brief = buildBrief(c, { cpiRelease: next && cal ? { date: next.date, period: next.period, publisher: cal.publisher, url: cal.source_url } : null });
  const pages = new Map<string, Page>();
  const t0 = Date.now();
  let searches = 0;
  let model: string | null = null;
  const call = async (system: string, prompt: string, schema: object, effort: string, step: string) => {
    const run = await runClaude({ system, prompt, schema, model: MODEL, effort, timeoutMs: TIMEOUT_MS, onDone: (lines) => writeFileSync(join(LOG_DIR, `${c.code}-${step}.jsonl`), lines.join("\n")) });
    for (const p of run.pages) pages.set(p.url, p);
    searches += run.searches;
    model ??= run.model;
    return run.output;
  };
  const seen = () => new Set([...pages.keys()].map(normalizeUrl));
  const review = async (output: unknown): Promise<{ draft?: SummaryDraft; item?: SummaryItem; problems: string[] }> => {
    const parsed = SummaryDraft.safeParse(output);
    if (!parsed.success) return { problems: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) };
    const draft = parsed.data;
    const { next_meeting: _m, ...text } = draft;
    void _m;
    const item = SummaryItem.safeParse({ code: c.code, as_of: today, data_as_of: snapshot.as_of_date, ...text });
    const problems = [...draftProblems(draft, brief, seen()), ...(item.success ? [] : item.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`)), ...(await deadLinks(draft))];
    return { draft, item: item.data, problems };
  };

  let output = await call(SYSTEM_PROMPT, buildPrompt(c.code, brief, today), DRAFT_SCHEMA, EFFORT, "draft");
  let r = await review(output);
  let notes: string[] = [];
  let fixes = 0;
  for (; r.draft; fixes++) {
    const facts = factProblems(FactCheck.parse(await call(FACTCHECK_SYSTEM, buildFactCheckPrompt(c.code, brief, today, r.draft), FACTCHECK_SCHEMA, "low", `factcheck-${fixes}`)), r.draft);
    r.problems.push(...facts.problems);
    notes = facts.notes;
    if (!r.problems.length || fixes === MAX_FIXES) break;
    console.log(`  ${c.code}  sent back to fix: ${r.problems.join(" | ")}`);
    output = await call(SYSTEM_PROMPT, buildRepairPrompt(c.code, brief, today, r.draft, r.problems, [...pages.values()]), DRAFT_SCHEMA, EFFORT, `fix-${fixes + 1}`);
    r = await review(output);
  }
  if (r.problems.length || !r.item || !r.draft) return { code: c.code, status: "failed", detail: r.problems.join(" | ") || "no usable answer" };

  save(r.item);
  const seconds = Math.round((Date.now() - t0) / 1000);
  const out: Outcome = {
    code: c.code,
    status: "ok",
    detail: `${searches} searches, ${seconds}s, ${model}, ${fixes ? `passed after ${fixes} ${fixes === 1 ? "fix" : "fixes"}` : "passed first time"}${notes.length ? ` (${notes.join("; ")})` : ""}`,
    noNews: r.item.no_fresh_news,
  };

  const i = meetingsFile.meetings.findIndex((m) => m.currency === c.code);
  const m = await checkNextMeeting(r.draft.next_meeting, meetingsFile.meetings[i], {
    today,
    bankUrl: bankUrl.get(c.code)!,
    seen: seen(),
    fetchPage: async (url) => (await getText(url, { noCache: true })).text,
  });
  if (m.kind === "update") {
    meetingsFile.meetings[i] = m.schedule;
    meetingsFile.updated = today;
    writeMeetings();
  }
  if (m.kind === "update" || m.kind === "check") return { ...out, meeting: m.note, meetingNeedsLook: m.kind === "check" };
  return out;
}

function save(item: SummaryItem) {
  const order = currencies.map((c) => c.code);
  saved.items = [...saved.items.filter((i) => i.code !== item.code), item].sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code));
  saved.generated_at_utc = new Date().toISOString();
  writeAtomic(SUMMARIES_PATH, `${JSON.stringify(SummariesFile.parse(saved), null, 1)}\n`);
}

/** Keeps the file's hand-edited layout: one bank per line. */
function writeMeetings() {
  const { meetings, ...head } = MeetingsFile.parse(meetingsFile);
  const top = JSON.stringify(head, null, 2).replace(/\n\}$/, "");
  writeAtomic(MEETINGS_PATH, `${top},\n  "meetings": [\n${meetings.map((m) => `    ${JSON.stringify(m)}`).join(",\n")}\n  ]\n}\n`);
}

// ---------------------------------------------------------------------------
// Run, a few at a time
// ---------------------------------------------------------------------------
mkdirSync(LOG_DIR, { recursive: true });
if (!todo.length) {
  console.log("Nothing to do: every summary is from today.");
  process.exit(0);
}
console.log(`Writing ${todo.length} ${todo.length === 1 ? "summary" : "summaries"} with your Claude Code login (${MODEL}, ${EFFORT} effort, ${PARALLEL} at a time). Numbers from ${fmtDate(snapshot.as_of_date)}.\n`);
if (snapshot.as_of_date < today) {
  const how = onGitHub ? "GitHub refreshes them each weekday, usually by late evening UTC" : "Run npm run fetch-data first for today's";
  console.log(`Note: these numbers are from ${snapshot.as_of_date}. ${how}.\n`);
}

const outcomes: Outcome[] = [];
let stop: string | null = null;
const queue = [...todo];
await Promise.all(
  Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      if (!stop && seat.utilization !== null && seat.utilization >= MAX_USAGE) stop = `your Claude Code 5-hour usage reached ${Math.round(seat.utilization * 100)}%`;
      if (stop) {
        outcomes.push({ code: c.code, status: "skipped", detail: stop });
        continue;
      }
      let o: Outcome;
      try {
        o = await summarize(c);
      } catch (e) {
        if (e instanceof ClaudeError && e.limitReached) stop = "your Claude Code usage limit was reached";
        o = { code: c.code, status: "failed", detail: e instanceof ClaudeError || e instanceof HttpError ? e.message : String(e) };
      }
      outcomes.push(o);
      console.log(`  ${o.code}  ${o.status === "ok" ? "done" : "FAILED"}: ${o.detail}${seat.utilization !== null ? ` [seat usage ${Math.round(seat.utilization * 100)}%]` : ""}`);
    }
  }),
);

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
const by = (s: Outcome["status"]) => outcomes.filter((o) => o.status === s);
const codes = (list: Outcome[]) => list.map((o) => o.code).join(", ");
console.log(`\nReport\n  Succeeded (${by("ok").length}): ${codes(by("ok")) || "none"}`);
const quiet = by("ok").filter((o) => o.noNews);
if (quiet.length) console.log(`  No fresh news (${quiet.length}): ${codes(quiet)}`);
if (by("failed").length) {
  console.log(`  Failed, previous summary kept (${by("failed").length}):`);
  for (const o of by("failed")) console.log(`    ${o.code}: ${o.detail}`);
}
if (by("skipped").length) {
  const when = seat.resetsAt ? ` after ${new Date(seat.resetsAt * 1000).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : " later";
  console.log(`  Not run (${by("skipped").length}): ${codes(by("skipped"))}\n    Stopped because ${stop}. Run npm run summaries -- --resume${when}.`);
}
const updated = outcomes.filter((o) => o.meeting && !o.meetingNeedsLook);
if (updated.length) console.log(`  Meeting dates updated in data/static/meetings.json:\n${updated.map((o) => `    ${o.code}: ${o.meeting}`).join("\n")}\n    The app shows new dates after the next data refresh.`);
const look = outcomes.filter((o) => o.meetingNeedsLook);
if (look.length) console.log(`  Meeting dates to check by hand:\n${look.map((o) => `    ${o.code}: ${o.meeting}`).join("\n")}`);

// ---------------------------------------------------------------------------
// Commit (only these two files) and upload to GitHub
// ---------------------------------------------------------------------------
if (by("ok").length && !flags.has("--no-commit")) {
  const git = gitIn(ROOT);
  const files = ["data/summaries.json", "data/static/meetings.json"];
  try {
    git("add", "--", ...files);
    git("commit", "-m", `Update AI summaries (${today}): ${codes(by("ok"))}`, "--", ...files);
    console.log(`\nSaved to git: ${git("log", "-1", "--format=%h %s")}`);
    if (hasGitHub(ROOT)) {
      push(ROOT);
      console.log("Uploaded to GitHub. The site updates in a few minutes.");
    } else console.log("Not pushed: this project isn't on GitHub yet.");
  } catch (e) {
    console.error(`\nThe summaries are saved in data/, but git reported a problem: ${(e as { stderr?: string }).stderr?.trim() || (e instanceof Error ? e.message : String(e))}`);
    process.exitCode = 1;
  }
}
if (by("failed").length) process.exitCode = 1;
