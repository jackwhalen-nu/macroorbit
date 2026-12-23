/**
 * Runs one headless Claude Code call (`claude -p`) on the local seat.
 *
 * Locked down on purpose:
 *  - only WebSearch and WebFetch exist in the session: no shell, no file access;
 *  - it runs in an empty temporary folder with none of your settings, plugins or connectors;
 *  - it gets a short allowlist of environment variables, so it can't see the data API keys in
 *    .env.local, and can't pick up an ANTHROPIC_API_KEY: it always uses the Claude Code login.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NO_CONTENT } from "./checks";

const ENV_ALLOWED = ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TMPDIR", "TERM", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE"];

export interface Page {
  title: string;
  url: string;
}

export interface ClaudeRun {
  output: unknown;
  /** Pages that appeared in search results or were fetched successfully. */
  pages: Page[];
  model: string | null;
  searches: number;
  fetches: number;
  seconds: number;
}

export class ClaudeError extends Error {
  constructor(
    message: string,
    /** The seat's usage limit was reached: stop the whole run, don't retry. */
    readonly limitReached = false,
  ) {
    super(message);
  }
}

/** Latest seat usage reported by the CLI (share of the 5-hour window, 0–1). */
export const seat: { utilization: number | null; resetsAt: number | null } = { utilization: null, resetsAt: null };

interface Block {
  type: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  is_error?: boolean;
  content?: unknown;
}
interface Event {
  type: string;
  subtype?: string;
  message?: { model?: string; content?: Block[] | string };
  is_error?: boolean;
  result?: string;
  structured_output?: unknown;
  errors?: string[];
  rate_limit_info?: { status?: string; resetsAt?: number; unifiedWindows?: Record<string, { utilization?: number; resetsAt?: number }> };
}

const textOf = (content: unknown): string =>
  typeof content === "string" ? content : Array.isArray(content) ? content.map((b) => (b as { text?: string }).text ?? "").join("\n") : "";

/** Turns the CLI's event stream into the result plus the list of pages really seen. */
export function readEvents(lines: string[]): Omit<ClaudeRun, "seconds"> & { error?: string; limitReached?: boolean } {
  const calls = new Map<string, { name: string; input: Record<string, unknown> }>();
  const pages = new Map<string, Page>();
  let output: unknown;
  let result: Event | undefined;
  let searches = 0;
  let fetches = 0;
  let limitReached = false;
  let model: string | null = null; // the writer; the CLI also uses a small helper model to read web pages
  for (const line of lines) {
    if (!line.startsWith("{")) continue; // notices that aren't events
    let e: Event;
    try {
      e = JSON.parse(line) as Event;
    } catch {
      continue;
    }
    if (e.type === "rate_limit_event" && e.rate_limit_info) {
      const w = e.rate_limit_info.unifiedWindows?.five_hour;
      if (typeof w?.utilization === "number") seat.utilization = w.utilization;
      seat.resetsAt = w?.resetsAt ?? e.rate_limit_info.resetsAt ?? seat.resetsAt;
      if (e.rate_limit_info.status === "rejected") limitReached = true;
    }
    if (e.type === "result") result = e;
    if (e.type === "assistant" && e.message?.model) model = e.message.model;
    const blocks = Array.isArray(e.message?.content) ? e.message.content : [];
    for (const b of blocks) {
      if (e.type === "assistant" && b.type === "tool_use" && b.id && b.name) {
        calls.set(b.id, { name: b.name, input: b.input ?? {} });
        if (b.name === "StructuredOutput") output = b.input;
        if (b.name === "WebSearch") searches++;
        if (b.name === "WebFetch") fetches++;
      }
      if (e.type === "user" && b.type === "tool_result" && b.tool_use_id && !b.is_error) {
        const call = calls.get(b.tool_use_id);
        const text = textOf(b.content);
        if (call?.name === "WebSearch") {
          for (const m of text.matchAll(/\{"title":("(?:[^"\\]|\\.)*"),"url":("(?:[^"\\]|\\.)*")/g)) {
            const p = { title: JSON.parse(m[1]) as string, url: JSON.parse(m[2]) as string };
            pages.set(p.url, p);
          }
        }
        if (call?.name === "WebFetch" && typeof call.input.url === "string" && !pages.has(call.input.url)) {
          pages.set(call.input.url, { title: "(page you fetched)", url: call.input.url });
        }
      }
    }
  }
  const base = { output: result?.structured_output ?? output, pages: [...pages.values()], model, searches, fetches };
  if (!result) return { ...base, error: "Claude Code stopped before finishing", limitReached };
  if (result.is_error || result.subtype !== "success") {
    const why = result.errors?.join("; ") || result.result || result.subtype || "unknown error";
    return { ...base, error: why.slice(0, 300), limitReached: limitReached || /usage limit|limit reached|hit your limit/i.test(why) };
  }
  if (base.output === undefined) return { ...base, error: "Claude Code returned no structured answer", limitReached };
  return { ...base, limitReached: false };
}

export interface ClaudeOptions {
  system: string;
  prompt: string;
  schema: object;
  model: string;
  effort: string;
  timeoutMs: number;
  /** Receives the raw event lines (for the debug log). */
  onDone?: (lines: string[], stderr: string) => void;
}

export function runClaude(o: ClaudeOptions): Promise<ClaudeRun> {
  const cwd = mkdtempSync(join(tmpdir(), "macroorbit-claude-"));
  const env: NodeJS.ProcessEnv = { NODE_ENV: "production" };
  for (const k of ENV_ALLOWED) if (process.env[k]) env[k] = process.env[k];
  const web = "WebSearch,WebFetch";
  const args = [
    "-p",
    "--safe-mode",
    "--strict-mcp-config",
    "--tools", web,
    "--allowedTools", web,
    "--disallowedTools", NO_CONTENT.map((d) => `WebFetch(domain:${d})`).join(","),
    "--permission-mode", "dontAsk",
    "--no-session-persistence",
    "--model", o.model,
    "--fallback-model", "opus",
    "--effort", o.effort,
    "--system-prompt", o.system,
    "--json-schema", JSON.stringify(o.schema),
    "--output-format", "stream-json",
    "--verbose",
  ];
  const started = Date.now();
  return new Promise<ClaudeRun>((resolve, reject) => {
    const child = spawn("claude", args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 5000).unref();
    }, o.timeoutMs);
    const finish = () => {
      clearTimeout(timer);
      rmSync(cwd, { recursive: true, force: true });
    };
    child.stdout.setEncoding("utf8").on("data", (d: string) => (out += d));
    child.stderr.setEncoding("utf8").on("data", (d: string) => (err += d));
    child.on("error", (e: NodeJS.ErrnoException) => {
      finish();
      reject(new ClaudeError(e.code === "ENOENT" ? "Claude Code isn't installed or isn't on your PATH (try `claude --version`)" : e.message));
    });
    child.on("close", () => {
      finish();
      const lines = out.split("\n");
      o.onDone?.(lines, err);
      const { error, limitReached, ...run } = readEvents(lines);
      if (timedOut) return reject(new ClaudeError(`took longer than ${Math.round(o.timeoutMs / 60_000)} minutes`));
      if (error) return reject(new ClaudeError(`${error}${err.trim() && !lines.some((l) => l.startsWith("{")) ? ` (${err.trim().slice(0, 200)})` : ""}`, limitReached));
      resolve({ ...run, seconds: Math.round((Date.now() - started) / 1000) });
    });
    child.stdin.on("error", () => {}); // the close handler reports what went wrong
    child.stdin.end(o.prompt);
  });
}
