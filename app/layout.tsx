import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MacroOrbit",
  description: "FX × rates, mapped: how exchange rates and interest rates connect across the G10 and major emerging markets.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
