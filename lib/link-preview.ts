import type { Metadata } from "next";

/** The title, text and picture shown when a page's link is shared (LinkedIn, iMessage, Slack, …). */
export function linkPreview(p: { title: string; description: string; url: string }): Pick<Metadata, "openGraph" | "twitter"> {
  return {
    openGraph: {
      type: "website",
      siteName: "MacroOrbit",
      ...p,
      images: [{ url: "/link-preview.jpg", type: "image/jpeg", width: 1200, height: 630, alt: "MacroOrbit: FX × rates, mapped. A globe of glowing dots, with countries colored by central bank policy rate." }],
    },
    twitter: { card: "summary_large_image" },
  };
}
