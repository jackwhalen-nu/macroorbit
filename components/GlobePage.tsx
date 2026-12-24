// The globe screen, used by the home page and every country page. Server component: runs at build
// time. Validates data/snapshot.json, data/summaries.json and the CPI calendar with zod (SPEC.md §8)
// and passes the globe only the fields it uses.
import ClientApp from "@/components/ClientApp";
import cpiCalendarJson from "@/data/static/cpi-calendar.json";
import snapshotJson from "@/data/snapshot.json";
import summariesJson from "@/data/summaries.json";
import { toGlobeData } from "@/lib/globe-data";
import type { CpiRelease } from "@/lib/panel";
import { CpiCalendarFile, Snapshot, SummariesFile, nextCpiRelease } from "@/lib/schema";

export default function GlobePage() {
  const snapshot = Snapshot.parse(snapshotJson);
  const calendar = CpiCalendarFile.parse(cpiCalendarJson).calendar;
  // Next release on or after the snapshot date, per currency (none = not on file).
  const cpiCalendar: Record<string, CpiRelease> = {};
  for (const r of calendar) {
    const next = nextCpiRelease(r, snapshot.as_of_date);
    if (next) cpiCalendar[r.currency] = { date: next.date, period: next.period, publisher: r.publisher, url: r.source_url };
  }
  return <ClientApp data={toGlobeData(snapshot)} cpiCalendar={cpiCalendar} summaries={SummariesFile.parse(summariesJson)} />;
}
