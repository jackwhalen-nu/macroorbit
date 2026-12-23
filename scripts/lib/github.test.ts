import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { pullLatest, push } from "./github";

/** Two real git copies of one project: this Mac, and the weekday job on GitHub. */
let dir: string;
let mac: string;
let bot: string;
const git = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const write = (repo: string, file: string, text: string) => writeFileSync(join(repo, "data", file), `${text}\n`);
const read = (repo: string, file: string) => readFileSync(join(repo, "data", file), "utf8").trim();
const commit = (repo: string, msg: string) => git(repo, "commit", "-qam", msg);
const identify = (repo: string) => {
  git(repo, "config", "user.name", "Test");
  git(repo, "config", "user.email", "test@example.com");
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "macroorbit-git-"));
  mac = join(dir, "mac");
  bot = join(dir, "bot");
  git(dir, "init", "-q", "--bare", "-b", "main", "github.git");
  mkdirSync(join(mac, "data"), { recursive: true });
  git(mac, "init", "-q", "-b", "main");
  identify(mac);
  write(mac, "snapshot.json", "monday");
  write(mac, "summaries.json", "old summaries");
  git(mac, "add", "-A");
  commit(mac, "start");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const connect = () => {
  git(mac, "remote", "add", "origin", join(dir, "github.git"));
  git(mac, "push", "-q", "origin", "main");
  git(dir, "clone", "-q", "github.git", "bot");
  identify(bot);
};
const refresh = (numbers: string) => {
  git(bot, "pull", "-q", "--rebase");
  write(bot, "snapshot.json", numbers);
  commit(bot, `numbers ${numbers}`);
  git(bot, "push", "-q");
};

describe("staying in step with GitHub", () => {
  test("does nothing before the project is on GitHub", () => {
    expect(pullLatest(mac)).toEqual({ connected: false, replacedLocalSnapshot: false });
  });

  test("gets the weekday job's numbers, then uploads summaries even if the job ran again meanwhile", () => {
    connect();
    refresh("tuesday");
    pullLatest(mac);
    expect(read(mac, "snapshot.json")).toBe("tuesday");

    write(mac, "summaries.json", "new summaries");
    commit(mac, "summaries");
    refresh("wednesday");
    push(mac);
    git(bot, "pull", "-q", "--rebase");
    expect([read(bot, "summaries.json"), read(bot, "snapshot.json")]).toEqual(["new summaries", "wednesday"]);
  });

  test("replaces an unpublished local snapshot with GitHub's, and keeps a copy", () => {
    connect();
    refresh("tuesday");
    write(mac, "snapshot.json", "local run");
    expect(pullLatest(mac).replacedLocalSnapshot).toBe(true);
    expect(read(mac, "snapshot.json")).toBe("tuesday");
    expect(readFileSync(join(mac, ".cache", "snapshot-local.json"), "utf8").trim()).toBe("local run");
  });

  test("keeps summaries from an interrupted run that weren't committed yet", () => {
    connect();
    refresh("tuesday");
    write(mac, "summaries.json", "half done");
    pullLatest(mac);
    expect([read(mac, "summaries.json"), read(mac, "snapshot.json")]).toEqual(["half done", "tuesday"]);
  });

  test("a real clash stops with a clear message and leaves the project as it was", () => {
    connect();
    refresh("tuesday");
    write(mac, "snapshot.json", "committed here");
    commit(mac, "local numbers");
    expect(() => pullLatest(mac)).toThrow("Couldn't combine");
    expect(read(mac, "snapshot.json")).toBe("committed here");
    expect(existsSync(join(mac, ".git", "rebase-merge"))).toBe(false);
  });
});
