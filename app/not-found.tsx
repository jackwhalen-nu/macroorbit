// Shown for an address that doesn't exist. Near misses such as /Brazil or /BRL go to the right country.
import type { Metadata } from "next";
import Link from "next/link";
import GoToPlace from "@/components/GoToPlace";
import SiteHeader from "@/components/SiteHeader";
import { sitePlaces } from "@/lib/site-places";

export const metadata: Metadata = { title: "Page not found · MacroOrbit" };

export default function NotFound() {
  return (
    <div className="min-h-dvh bg-[#0A0B0D] text-[15px] leading-relaxed text-[#c9ced6]">
      <GoToPlace places={sitePlaces().map(({ slug, code }) => ({ slug, code }))} />
      <SiteHeader current={null} width="max-w-[960px]" />
      <main className="mx-auto max-w-[960px] px-5 pb-16 pt-6 sm:pt-10">
        <h1 className="text-[27px] leading-[1.2] tracking-[-0.01em] text-white sm:text-[32px]">There’s no page at this address</h1>
        <p className="mt-3 max-w-[60ch]">
          If you were looking for a country, it may not be one MacroOrbit covers.{" "}
          <Link href="/" className="text-white underline decoration-white/25 underline-offset-[3px] hover:decoration-white">
            Open the globe
          </Link>{" "}
          to see the ones it does.
        </p>
      </main>
    </div>
  );
}
