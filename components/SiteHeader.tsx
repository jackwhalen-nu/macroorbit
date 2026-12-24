/** Logo and page links at the top of the text pages (the globe has its own sidebar). */
import Link from "next/link";
import Logo from "./Logo";

export const PAGES = [
  { href: "/", label: "Globe" },
  { href: "/compare", label: "Compare" },
  { href: "/calculator", label: "Calculator" },
  { href: "/about", label: "About" },
] as const;

export default function SiteHeader({ current, width }: { current: (typeof PAGES)[number]["href"] | null; width: string }) {
  return (
    <header className={`mx-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-5 ${width}`}>
      <Link href="/" className="flex items-center gap-2" aria-label="MacroOrbit: open the globe">
        <Logo />
        <span className="text-[15px] lowercase tracking-wide text-[#e6e9ee]">macroorbit</span>
      </Link>
      <nav aria-label="Pages" className="flex gap-4 text-[13px] sm:gap-5">
        {PAGES.map((p) =>
          p.href === current ? (
            <span key={p.href} aria-current="page" className="py-1 text-[#e6e9ee]">
              {p.label}
            </span>
          ) : (
            <Link key={p.href} href={p.href} className="py-1 text-[#8A9099] hover:text-white">
              {p.label}
            </Link>
          ),
        )}
      </nav>
    </header>
  );
}
