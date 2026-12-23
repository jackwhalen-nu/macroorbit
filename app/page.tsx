// Server component: runs at build time. Validates data/snapshot.json with zod (SPEC.md §8) and
// passes the globe only the fields it uses.
import ClientApp from "@/components/ClientApp";
import snapshotJson from "@/data/snapshot.json";
import { toGlobeData } from "@/lib/globe-data";
import { Snapshot } from "@/lib/schema";

export default function Home() {
  const snapshot = Snapshot.parse(snapshotJson);
  return <ClientApp data={toGlobeData(snapshot)} />;
}
