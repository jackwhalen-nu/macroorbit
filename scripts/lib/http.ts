/**
 * Polite HTTP for free public APIs:
 *  - a pause between requests to the same host,
 *  - retries with exponential backoff on network errors, HTTP 429 and 5xx,
 *  - a local cache of raw responses in .cache/http (git-ignored) so repeated runs during
 *    development don't hit the APIs again. Cache is off in CI and with --fresh.
 * Secrets (API keys, passwords) are scrubbed from anything that is printed or thrown.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { secretValues } from "./env";

const CACHE_DIR = join(process.cwd(), ".cache", "http");
const USER_AGENT = "MacroOrbit/0.1 (non-commercial portfolio project; daily data refresh)";
const lastHit = new Map<string, number>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const httpConfig = {
  /** Reuse cached responses younger than this. 0 = always fetch. */
  cacheHours: process.env.CI ? 0 : Number(process.env.MACROORBIT_CACHE_HOURS ?? 6),
  /** Pause between requests to the same host. */
  delayMs: 600,
  retries: 3,
  timeoutMs: 45_000,
};

export function scrub(text: string): string {
  let out = text.replace(/(api_key|user|pass|password|token)=([^&\s"']+)/gi, "$1=***");
  for (const s of secretValues()) out = out.split(s).join("***");
  return out;
}

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(scrub(message));
  }
}

export interface GetOptions {
  accept?: string;
  delayMs?: number;
  /** Cache key override, for URLs that contain secrets that may rotate. */
  cacheKey?: string;
  noCache?: boolean;
}

export interface HttpResult {
  text: string;
  cached: boolean;
}

async function download(url: string, opts: GetOptions): Promise<{ bytes: Buffer; cached: boolean }> {
  const key = createHash("sha256").update(opts.cacheKey ?? url).digest("hex").slice(0, 32);
  const file = join(CACHE_DIR, `${key}.txt`);
  if (!opts.noCache && httpConfig.cacheHours > 0 && existsSync(file)) {
    const ageH = (Date.now() - statSync(file).mtimeMs) / 3_600_000;
    if (ageH < httpConfig.cacheHours) return { bytes: readFileSync(file), cached: true };
  }

  const host = new URL(url).host;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= httpConfig.retries; attempt++) {
    const wait = (lastHit.get(host) ?? 0) + (opts.delayMs ?? httpConfig.delayMs) - Date.now();
    if (wait > 0) await sleep(wait);
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: opts.accept ?? "*/*" },
        signal: AbortSignal.timeout(httpConfig.timeoutMs),
      });
      lastHit.set(host, Date.now());
      const bytes = Buffer.from(await res.arrayBuffer());
      if (res.status === 429 || res.status >= 500) throw new HttpError(`HTTP ${res.status} from ${host}`, res.status);
      if (!res.ok) throw new HttpError(`HTTP ${res.status} from ${host}: ${bytes.toString("utf8").slice(0, 120)}`, res.status);
      mkdirSync(CACHE_DIR, { recursive: true });
      writeFileSync(file, bytes);
      return { bytes, cached: false };
    } catch (e) {
      lastErr = e;
      lastHit.set(host, Date.now());
      const retryable = !(e instanceof HttpError) || e.status === 429 || e.status >= 500;
      if (!retryable || attempt === httpConfig.retries) break;
      await sleep(1000 * 2 ** attempt);
    }
  }
  throw lastErr instanceof HttpError ? lastErr : new HttpError(`request to ${host} failed: ${String(lastErr)}`, 0);
}

export async function getText(url: string, opts: GetOptions = {}): Promise<HttpResult> {
  const { bytes, cached } = await download(url, opts);
  return { text: new TextDecoder().decode(bytes), cached };
}

/** For files that aren't text, such as a zip. */
export async function getBytes(url: string, opts: GetOptions = {}): Promise<Buffer> {
  return (await download(url, opts)).bytes;
}

export async function getJson<T = unknown>(url: string, opts: GetOptions = {}): Promise<T> {
  const { text } = await getText(url, { accept: "application/json", ...opts });
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(`expected JSON from ${new URL(url).host}, got: ${text.slice(0, 80)}`, 0);
  }
}

/** Minimal CSV parser with quoted fields; `sep` defaults to comma. Returns rows of cells, header first. */
export function parseCsvRows(text: string, sep = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.length > 1 || r[0]);
}

/** The same, as one object per row, keyed by the header. */
export function parseCsv(text: string, sep = ","): Record<string, string>[] {
  const [head, ...rest] = parseCsvRows(text, sep);
  if (!head) return [];
  return rest.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}
