/**
 * Reads `.env.local` (if present) without printing anything. Values already set in the real
 * environment win, so GitHub Actions secrets work unchanged in Phase 5.
 * Tolerates spaces around "=" and optional quotes.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

let loaded = false;

export function loadEnv(root = process.cwd()): void {
  if (loaded) return;
  loaded = true;
  const file = join(root, ".env.local");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, "$2");
    if (value && process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}

export function env(name: string): string | undefined {
  loadEnv();
  const v = process.env[name];
  return v && v.trim() ? v.trim() : undefined;
}

/** Every secret value we know about, so logs can scrub them. */
export function secretValues(): string[] {
  return ["FRED_API_KEY", "BCCH_USER", "BCCH_PASS"].map(env).filter((v): v is string => !!v);
}
