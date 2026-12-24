// Forward calculator (SPEC.md §2, Phase 6). The page is built once with the snapshot's numbers; the
// math then runs in the visitor's browser.
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import Calculator from "@/components/Calculator/Calculator";
import SiteHeader from "@/components/SiteHeader";
import snapshotJson from "@/data/snapshot.json";
import { calculatorPairs } from "@/lib/calculator";
import { linkPreview } from "@/lib/link-preview";
import { Snapshot } from "@/lib/schema";

const description = "Work out a theoretical FX forward for 29 currency pairs, then change the spot rate or either interest rate and watch it move.";

export const metadata: Metadata = {
  title: "Forward calculator · MacroOrbit",
  description,
  ...linkPreview({ title: "MacroOrbit forward calculator", description, url: "/calculator" }),
};

export default function CalculatorPage() {
  const pairs = calculatorPairs(Snapshot.parse(snapshotJson));
  return (
    <div className="min-h-dvh bg-[#0A0B0D] text-[14px] leading-relaxed text-[#aab0b9]">
      <SiteHeader current="/calculator" width="max-w-[960px]" />
      <main className="mx-auto max-w-[960px] px-5 pb-16 pt-6 sm:pt-10">
        <h1 className="text-[27px] leading-[1.2] tracking-[-0.01em] text-white sm:text-[32px]">Forward calculator</h1>
        <p className="mb-8 mt-3 max-w-[64ch] text-[15px] text-[#c9ced6]">Pick a pair and a date, then change the spot rate or either interest rate and watch the forward move. It starts from this site’s latest numbers.</p>
        {/* The chosen pair comes from the web address, which is only known in the browser. */}
        <Suspense fallback={<div className="min-h-[640px] text-[13px] text-[#8A9099]">Loading the calculator…</div>}>
          <Calculator pairs={pairs} />
        </Suspense>
        <div className="mt-10 max-w-[70ch] space-y-2 border-t border-white/[0.07] pt-6 text-[12.5px] text-[#8A9099]">
          <p>
            These forwards are theoretical. They start from central bank policy rates, while real quotes use market rates for the exact period and include the cross-currency basis. Real dates also skip weekends and holidays.{" "}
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
