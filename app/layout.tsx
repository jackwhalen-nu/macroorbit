import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { linkPreview } from "@/lib/link-preview";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", display: "swap" });

const description = "FX × rates, mapped: how exchange rates and interest rates connect across the G10 and major emerging markets.";

// The tab icons are the image files in this folder (npm run build-images).
export const metadata: Metadata = {
  metadataBase: new URL("https://macroorbit.vercel.app"), // link previews need full web addresses
  title: "MacroOrbit",
  description,
  ...linkPreview({ title: "MacroOrbit: FX × rates, mapped", description, url: "/" }),
};

export const viewport: Viewport = { themeColor: "#0A0B0D", colorScheme: "dark" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
