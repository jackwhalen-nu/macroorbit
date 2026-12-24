"use client";
import { useEffect, useState } from "react";

const TEXT = { ready: "Copy link", copied: "Copied", failed: "Copy it from the address bar" };

/** Copies the open country's web address, ready to paste into a message. */
export default function CopyLink({ path }: { path: string }) {
  const [state, setState] = useState<keyof typeof TEXT>("ready");
  useEffect(() => {
    if (state === "ready") return;
    const t = setTimeout(() => setState("ready"), state === "copied" ? 2000 : 6000);
    return () => clearTimeout(t);
  }, [state]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin + path);
      setState("copied");
    } catch {
      setState("failed"); // the browser refused; the address bar shows the same link
    }
  };
  return (
    <button type="button" onClick={copy} className="rounded-md border border-white/10 px-2 py-1 text-[11px] leading-none text-[#c9ced6] hover:border-white/25 hover:text-white">
      <span aria-live="polite">{TEXT[state]}</span>
    </button>
  );
}
