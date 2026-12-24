"use client";
import { useEffect } from "react";
import { type Place, guessPlace } from "@/lib/places";

/** On the "no page here" screen: if the address was a near miss for a country, go there. */
export default function GoToPlace({ places }: { places: Pick<Place, "slug" | "code">[] }) {
  useEffect(() => {
    const slug = guessPlace(window.location.pathname, places);
    if (slug && window.location.pathname !== `/${slug}`) window.location.replace(`/${slug}`);
  }, [places]);
  return null;
}
