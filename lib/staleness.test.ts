import { describe, expect, test } from "vitest";
import { addBusinessDays, businessDaysBetween } from "./dates";
import { assessFreshness, decisionsSince, keptSpotLag, withinLimit } from "./staleness";

describe("business days", () => {
  test("Fri → Mon is one business day", () => {
    expect(businessDaysBetween("2026-12-18", "2026-12-21")).toBe(1);
    expect(addBusinessDays("2026-12-18", 1)).toBe("2026-12-21");
  });
});

describe("daily data: normal lag + 5 business days", () => {
  test("ECB-style source (lag 1): fine for 6 business days, then dropped", () => {
    expect(withinLimit("2026-12-14", { kind: "daily", businessDays: 1 }, "2026-12-22").ok).toBe(true); // 6 bd later
    expect(withinLimit("2026-12-14", { kind: "daily", businessDays: 1 }, "2026-12-23").ok).toBe(false); // 7 bd later
  });
  test("a weekly source gets its lag on top (BIS lag 7 → 12 business days)", () => {
    expect(withinLimit("2026-12-15", { kind: "daily", businessDays: 7 }, "2026-12-31").ok).toBe(true);
  });
});

describe("monthly data: normal lag + 2 months", () => {
  const lag = { kind: "monthly", months: 2 } as const;
  test("September CPI with a 2-month lag is fine until the end of January", () => {
    expect(withinLimit("2026-09", lag, "2027-01-31").ok).toBe(true);
    expect(withinLimit("2026-09", lag, "2027-02-01").ok).toBe(false);
  });
});

describe("annual data: one missed release", () => {
  test("2025 annual value is fine until mid-2027", () => {
    expect(withinLimit("2025", { kind: "annual" }, "2027-06-30").ok).toBe(true);
    expect(withinLimit("2025", { kind: "annual" }, "2027-07-01").ok).toBe(false);
  });
});

describe("policy rates: valid until the next scheduled decision", () => {
  const policy = { decisions: ["2026-12-04", "2027-02-05", "2027-04-08"], calendarThrough: "2027-12-31", source: "BIS" };
  const lag = { kind: "daily", businessDays: 7 } as const;
  test("no decision since as_of → ok", () => {
    expect(assessFreshness({ asOf: "2026-12-15", lag, today: "2026-12-22", policy }).status).toBe("ok");
  });
  test("one decision since as_of → stale, with the date in the reason", () => {
    const f = assessFreshness({ asOf: "2026-10-19", lag, today: "2026-12-22", policy });
    expect(f.status).toBe("stale");
    expect(f.reason).toContain("2026-12-04");
  });
  test("two decisions since as_of → missing", () => {
    expect(assessFreshness({ asOf: "2026-10-19", lag, today: "2027-02-06", policy }).status).toBe("missing");
  });
  test("a decision on the as_of day itself counts as possibly not reflected", () => {
    expect(decisionsSince("2026-12-04", policy.decisions, "2026-12-22")).toEqual(["2026-12-04"]);
  });
  test("no published schedule → falls back to the daily rule", () => {
    const noSchedule = { decisions: [], calendarThrough: null, source: "BIS" };
    expect(assessFreshness({ asOf: "2026-12-15", lag, today: "2026-12-22", policy: noSchedule }).status).toBe("ok");
    expect(assessFreshness({ asOf: "2026-11-01", lag, today: "2026-12-22", policy: noSchedule }).status).toBe("missing");
  });
});

describe("values carried over after a failed fetch", () => {
  test("are stale while inside the limit", () => {
    const f = assessFreshness({ asOf: "2026-12-21", lag: { kind: "daily", businessDays: 1 }, today: "2026-12-22", carriedOver: true, carriedReason: "HTTP 503" });
    expect(f.status).toBe("stale");
    expect(f.reason).toContain("HTTP 503");
  });
  test("are dropped once past the limit", () => {
    expect(assessFreshness({ asOf: "2026-11-01", lag: { kind: "daily", businessDays: 1 }, today: "2026-12-22", carriedOver: true }).status).toBe("missing");
  });
});

describe("an exchange rate kept after its source fails", () => {
  const kept = (source: string, today: string) => assessFreshness({ asOf: "2026-12-15", lag: keptSpotLag(source), today, carriedOver: true, carriedReason: "HTTP 503" }).status;
  test("BIS rates (about 7 business days behind) stay, marked stale, for 12 business days", () => {
    expect(kept("BIS US dollar exchange rates (daily)", "2026-12-25")).toBe("stale"); // USD/CLP was dropped on this day
    expect(kept("BIS US dollar exchange rates (daily)", "2026-12-31")).toBe("stale");
    expect(kept("BIS US dollar exchange rates (daily)", "2027-01-04")).toBe("missing");
  });
  test("same-day sources keep the shorter limit", () => {
    expect(kept("ECB euro reference rates (cross via EUR/USD)", "2026-12-24")).toBe("stale");
    expect(kept("ECB euro reference rates (cross via EUR/USD)", "2026-12-25")).toBe("missing");
  });
});
