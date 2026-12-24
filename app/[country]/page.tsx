// One page per covered place: /brazil, /germany, /euro-area. It is the same globe, which opens the
// country named in the address; only the title and the link preview differ.
import type { Metadata } from "next";
import GlobePage from "@/components/GlobePage";
import { linkPreview } from "@/lib/link-preview";
import { pageTitle } from "@/lib/places";
import { sitePlaces } from "@/lib/site-places";

export const dynamicParams = false; // any other address is "page not found"

export const generateStaticParams = () => sitePlaces().map((p) => ({ country: p.slug }));

export async function generateMetadata({ params }: PageProps<"/[country]">): Promise<Metadata> {
  const { country } = await params;
  const p = sitePlaces().find((x) => x.slug === country)!;
  // No figures here: LinkedIn and others keep old previews for days, so a number would go out of date.
  const description = `${p.name} on an interactive 3D globe: ${p.pair ? `${p.pair}, ` : ""}central bank policy, ${p.pair ? "forwards, " : ""}inflation and what’s driving the currency.`;
  return {
    title: pageTitle(p.name),
    description,
    ...linkPreview({ title: `${p.name}: FX × rates on MacroOrbit`, description, url: `/${p.slug}` }),
  };
}

export default function CountryPage() {
  return <GlobePage />;
}
