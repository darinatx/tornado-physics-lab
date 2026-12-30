/** Where a place is by the names of its roads (Spec 16, Street names). */
import { NEAR } from "../../config/names";
import { crossPaths, nearestOnPath, pathEnd, pathStart } from "../../core/terrain/paths";
import type { Path } from "../../core/terrain/paths";

/** Of a generated town: its name, how many live there, and the roads round the places its report speaks of, in the world's coordinates. */
export interface PlaceRecord {
  /** Its type and number: what brings it back. */
  id: string;
  town: string;
  people: number;
  roads: { name: string; path: Path }[];
}

const COMPASS8 = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;

/** How far from a place two roads meet, where they do so nearest to it; null: they don't. */
function meeting(a: Path, b: Path, x: number, z: number): number | null {
  const at = crossPaths(a, b).map((c) => ({ x: c.x, z: c.z }));
  for (const [p, q] of [[a, b], [b, a]] as const) for (const e of [pathStart(p), pathEnd(p)]) if (nearestOnPath(q, e.x, e.z).d < NEAR.meet) at.push(e);
  return at.length ? Math.min(...at.map((o) => Math.hypot(o.x - x, o.z - z))) : null;
}

/** "near Oak Street and 3rd Avenue", "0.4 km N of County Road 12"; null: no road is anywhere near, or their names aren't known. */
export function roadsNear(place: PlaceRecord | undefined, x: number, z: number, dist: (m: number) => string): string | null {
  if (!place) return null;
  const all = place.roads.map((r) => ({ ...r, at: nearestOnPath(r.path, x, z) })).sort((a, b) => a.at.d - b.at.d);
  const first = all[0];
  if (!first || first.at.d > NEAR.far) return null;
  if (first.at.d > NEAR.road) return `${dist(first.at.d)} ${COMPASS8[Math.round(((Math.atan2(x - first.at.x, first.at.z - z) * 180) / Math.PI + 360) / 45) % 8]} of ${first.name}`;
  // The nearest crossing along it.
  let best: { name: string; d: number } | null = null;
  const own = all.filter((r) => r.name === first.name && r.at.d < NEAR.road + NEAR.crossing);
  for (const o of all) {
    if (o.name === first.name || o.at.d > NEAR.crossing) continue;
    for (const p of own) {
      const d = meeting(p.path, o.path, x, z);
      if (d !== null && d <= NEAR.crossing && (!best || d < best.d)) best = { name: o.name, d };
    }
  }
  return `near ${first.name}${best ? ` and ${best.name}` : ""}`;
}
