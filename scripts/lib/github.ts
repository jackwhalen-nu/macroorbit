/**
 * Keeps this computer in step with GitHub, where the weekday job (.github/workflows/daily-data.yml)
 * also commits. Without it, `npm run summaries` would be behind after every refresh and couldn't push.
 * Does nothing if the project isn't connected to GitHub.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const SNAPSHOT = "data/snapshot.json";

export function gitIn(root: string) {
  return (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trimEnd();
}

const reason = (e: unknown) => (e as { stderr?: string }).stderr?.trim() || String(e);

export const hasGitHub = (root: string) => gitIn(root)("remote").split("\n").includes("origin");

/** Replays local commits on top of GitHub's. Uncommitted edits are set aside and put back. */
function rebase(root: string) {
  const git = gitIn(root);
  try {
    git("pull", "--rebase", "--autostash", "origin", "main");
  } catch (e) {
    const why = reason(e);
    try {
      git("rebase", "--abort"); // leave the project as it was
    } catch {
      // no rebase was in progress
    }
    throw new Error(`Couldn't combine this computer's version with GitHub's: ${why}`);
  }
}

/**
 * Downloads the latest numbers before the summaries are written, so they use the ones on the live
 * site. An uncommitted local snapshot is never on the site: it is copied to `.cache/` and replaced.
 */
export function pullLatest(root: string): { connected: boolean; replacedLocalSnapshot: boolean } {
  if (!hasGitHub(root)) return { connected: false, replacedLocalSnapshot: false };
  const git = gitIn(root);
  const localSnapshot = git("status", "--porcelain", "--", SNAPSHOT) !== "";
  if (localSnapshot) {
    mkdirSync(join(root, ".cache"), { recursive: true });
    copyFileSync(join(root, SNAPSHOT), join(root, ".cache", "snapshot-local.json"));
    git("restore", "--staged", "--worktree", "--", SNAPSHOT);
  }
  rebase(root);
  return { connected: true, replacedLocalSnapshot: localSnapshot };
}

/** Uploads local commits, combining them first with anything GitHub committed in the meantime. */
export function push(root: string) {
  rebase(root);
  gitIn(root)("push", "origin", "HEAD:main");
}
