/** The covered places, from the latest snapshot and the globe's map. Build time only: both files are large. */
import snapshotJson from "@/data/snapshot.json";
import globeJson from "@/public/globe/countries.json";
import { listPlaces } from "./places";
import { Snapshot } from "./schema";

export const sitePlaces = () => listPlaces(Snapshot.parse(snapshotJson).currencies, globeJson.countries);
