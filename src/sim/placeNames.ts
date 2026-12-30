/** Adds to a storm's record what the places in its report are called (Spec 16, Street names): the town, and the roads round where the storm began, ended, hit hardest and turned. */
import { NEAR } from "../config/names";
import { TILE } from "../config/towns";
import { nearestOnPath } from "../core/terrain/paths";
import type { Path } from "../core/terrain/paths";
import { trackTurn } from "./report/narrative";
import type { PlaceRecord } from "./report/places";
import type { Survey } from "./report/survey";
import type { StormRecord } from "./stormRecord";
import type { TownId } from "./mixedTown";
import { isGenerated } from "./towns/townId";
import { wholeTown } from "./towns/whole";

const mm = (v: number) => Math.round(v * 1000) / 1000;

/** The places a report speaks of. */
function spoken(record: StormRecord, survey: Survey): { x: number; z: number }[] {
  const on = record.track.filter((t) => t.vMax > 0);
  const rated = survey.ratingPoint === null ? null : survey.points[survey.ratingPoint];
  const { start, end } = survey;
  return [on[0], record.track[record.track.length - 1], rated, start, end, survey.truePeak, trackTurn(record)?.at].flatMap((p) => (p ? [{ x: p.x, z: p.z }] : []));
}

/** Only these few tiles' streets are looked up, and only now: a storm's steps cost nothing for it. */
export function namePlaces(record: StormRecord, survey: Survey, town: TownId): void {
  if (!isGenerated(town)) return;
  const w = wholeTown(town);
  const names = w.names;
  const roads = new Map<string, { name: string; path: Path }>();
  const done = new Map<number, { name: string; path: Path }[]>();
  for (const p of spoken(record, survey)) {
    const near: { name: string; path: Path; d: number }[] = [];
    const [a, b] = [w.at(p.x - NEAR.road, p.z - NEAR.road), w.at(p.x + NEAR.road, p.z + NEAR.road)];
    for (let j = a.j; j <= b.j; j++)
      for (let i = a.i; i <= b.i; i++) {
        const k = w.key(i, j);
        if (k < 0) continue;
        if (!done.has(k)) done.set(k, names.roads(i, j).map((r) => ({ name: r.name, path: r.path.map((q) => ({ x: mm(q.x - w.dx), z: mm(q.z - w.dz), h: q.h, k: q.k, l: mm(q.l) })) })));
        near.push(...done.get(k)!.map((r) => ({ ...r, d: nearestOnPath(r.path, p.x, p.z).d })));
      }
    const most = Math.max(NEAR.road + NEAR.crossing, Math.min(NEAR.far, ...near.map((r) => r.d)));
    for (const { name, path, d } of near) if (d <= most) roads.set(`${name} ${JSON.stringify(path)}`, { name, path });
  }
  const place: PlaceRecord = { id: town, town: names.town, people: names.people, roads: [...roads.values()] };
  record.place = place;
}
