"use client";
/**
 * The globe needs the browser (WebGL), so it is loaded only on the client. While it loads, the
 * page shows the canvas color and the wordmark, so the first paint already looks like MacroOrbit.
 */
import dynamic from "next/dynamic";
import type { GlobeData } from "@/lib/globe-data";
import type { CpiRelease } from "@/lib/panel";
import type { SummariesFile } from "@/lib/schema";

const MacroOrbitApp = dynamic(() => import("./MacroOrbitApp"), {
  ssr: false,
  loading: () => (
    <div className="flex h-dvh items-center justify-center bg-[#0A0B0D] text-[13px] lowercase tracking-wide text-[#8A9099]">macroorbit</div>
  ),
});

export default function ClientApp({ data, cpiCalendar, summaries }: { data: GlobeData; cpiCalendar: Record<string, CpiRelease>; summaries: SummariesFile }) {
  return <MacroOrbitApp data={data} cpiCalendar={cpiCalendar} summaries={summaries} />;
}
