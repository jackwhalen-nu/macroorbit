// Two currencies side by side (SPEC.md §2, Phase 6). The page is built once with the snapshot's
// numbers; choosing the two happens in the visitor's browser.
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import Compare from "@/components/Compare/Compare";
import SiteHeader from "@/components/SiteHeader";
import snapshotJson from "@/data/snapshot.json";
import { toGlobeData } from "@/lib/globe-data";
import { linkPreview } from "@/lib/link-preview";
import { Snapshot } from "@/lib/schema";
import { sitePlaces } from "@/lib/site-places";

const description = "Put any two of 30 currencies side by side: interest rates, inflation, growth, the past year against the dollar, and the exchange rate between them.";

export const metadata: Metadata = {
  title: "Compare two currencies · MacroOrbit",
  description,
  ...linkPreview({ title: "Compare two currencies on MacroOrbit", description, url: "/compare" }),
};

export default function ComparePage() {
  const data = toGlobeData(Snapshot.parse(snapshotJson));
  // Each currency's main page on the globe: the euro area for EUR, Brazil for BRL.
  const pages: Record<string, { slug: string; name: string }> = {};
  for (const p of sitePlaces()) pages[p.code] ??= { slug: p.slug, name: p.name };
  return (
    <div className="min-h-dvh bg-[#0A0B0D] text-[14px] leading-relaxed text-[#aab0b9]">
      <SiteHeader current="/compare" width="max-w-[960px]" />
      <main className="mx-auto max-w-[960px] px-5 pb-16 pt-6 sm:pt-10">
        <h1 className="text-[27px] leading-[1.2] tracking-[-0.01em] text-white sm:text-[32px]">Compare two currencies</h1>
        <p className="mb-8 mt-3 max-w-[64ch] text-[15px] text-[#c9ced6]">Pick any two to see their interest rates, inflation and growth side by side, and the exchange rate between them.</p>
        {/* The chosen pair comes from the web address, which is only known in the browser. */}
        <Suspense fallback={<div className="min-h-[900px] text-[13px] text-[#8A9099]">Loading the comparison…</div>}>
          <Compare currencies={data.currencies} today={data.asOfDate} pages={pages} />
        </Suspense>
        <div className="mt-10 max-w-[70ch] space-y-2 border-t border-white/[0.07] pt-6 text-[12.5px] text-[#8A9099]">
          <p>
            Both exchange rates are taken against the US dollar and divided to get the rate between the two. The forward is theoretical: it starts from central bank policy rates, while real quotes use market rates.{" "}
            <Link href="/about#forwards" className="text-[#dfe3e8] underline decoration-white/25 underline-offset-[3px] hover:text-white">
              How the forwards are calculated
            </Link>
          </p>
          <p>Nothing here is investment advice.</p>
        </div>
      </main>
    </div>
  );
}
