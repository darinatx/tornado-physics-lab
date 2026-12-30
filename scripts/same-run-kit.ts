/**
 * What `npm run same` compares (Spec 18, "The same run"): everything a run holds, as a hash per part, taken every so
 * often. What it runs is handed to it (`Kit`), so one version of this file can drive the code of two commits.
 */
import { createHash } from "node:crypto";
import type { BlockBuilding } from "../src/core/blocks/types";
import type { Building } from "../src/core/damage/types";
import type { SimHost as Host, SimMirror as Mirror, ToHost, FromHost } from "../src/sim/simMirror";
import type { Sim } from "../src/sim/loop";

export interface Kit {
  SimHost: typeof Host;
  SimMirror: typeof Mirror;
  makeSim: () => Sim;
}

/** Hashes by part at one moment. */
export interface Check {
  t: number;
  parts: Record<string, string>;
}

/** (A number's text is its exact value, but for −0 and what isn't finite.) */
const text = (v: unknown): string =>
  JSON.stringify(v, (_, x) => (typeof x === "number" && !Number.isFinite(x) ? String(x) : ArrayBuffer.isView(x) ? Array.from(x as Float64Array) : x)) ?? "–";
const of = (...parts: (unknown | ArrayBufferView)[]): string => {
  const h = createHash("sha1");
  for (const p of parts) h.update(ArrayBuffer.isView(p) ? new Uint8Array(p.buffer, p.byteOffset, p.byteLength) : text(p));
  return h.digest("hex").slice(0, 12);
};

type Seen = Pick<Mirror, "debris" | "detail" | "snapshot" | "world">;
type Holder = Record<"failed" | "cover" | "deck", unknown>;

/** What has failed in a list of parts, and where in it. */
const gone = (l: readonly unknown[] | null | undefined): unknown[] =>
  (l as readonly (Holder | null)[] | null | undefined)?.flatMap((p, i) => (p && (p.failed || p.cover || p.deck) ? [i, p.failed, p.cover, p.deck] : [])) ?? [];

const house = (b: Building): unknown[] => {
  const x = b.extras;
  return [
    b.dod, b.breached, !!b.detail, b.shift, b.sidingLost, b.coverLost, b.holes, b.detailFailures,
    ...[b.panels, b.siding, b.panes, [b.garage], b.sections, b.bays, [b.floor], b.partitions, [b.coreRoom], [b.anchorage], [b.sweep]].map(gone),
    ...(x ? [x.veneer, [x.porch], [x.chimney], x.gutters, [x.condenser], x.fence, x.contents].map(gone) : []),
    b.standIn ? house(b.standIn) : null,
  ];
};

/** What a sim or its mirror shows. `mirror`: leave out what only the sim has. */
export function look(s: Seen, mirror: boolean): Record<string, string> {
  const { world, debris } = s;
  // (Before Spec 08 v1.25 each building kept it.)
  const edge = (b: Building | BlockBuilding) => (world.closestEdge ? world.closestEdge(b) : "samples" in b ? Math.min(...(b.members ?? [b]).map((m) => (m as unknown as { closestEdge: number }).closestEdge)) : (b as unknown as { closestEdge: number }).closestEdge);
  const { terrain, groundTrack, groundCover: _, ...snap } = s.snapshot;
  const all = [...world.buildings, ...world.blocks];
  return {
    snapshot: of(snap),
    // (Not `rev`, `minCap` and the like: bookkeeping, which a change may keep in another way.)
    houses: of(world.buildings.map(house)),
    // (Only what was lost: a new kind of part, none of it lost, is no difference.)
    blocks: of(world.blocks.map((b) => [b.dod, b.ownDod, b.bayState, b.cellState, b.shift, b.rolledAt, b.log, Object.entries(b.lost).filter(([, n]) => n)])),
    peaks: of(Float64Array.from(all, (b) => b.peakMph)),
    edges: of(Float64Array.from(all, edge)),
    ...(mirror ? {} : { pressures: of(Float64Array.from(world.buildings, (b) => b.deficitIn), world.blocks.map((b) => b.deficitIn)) }),
    pieces: of(debris.pieces.map((p) => [p.id, p.kind, p.pos, p.q, !!p.resting, !!p.hidden, p.represents, ...(mirror ? [] : [p.vel])])),
    settled: of(debris.settled.map((p) => [p.id, p.pos, p.q, !!p.hidden]), debris.settledDropped),
    aloft: of(debris.aloft.map((p) => [p.id, p.pos, Math.fround(p.water ?? 0)])),
    trees: of(world.trees?.states.map((t) => (mirror ? [t.dod, t.mode, Math.fround(t.crownLeft)] : t))),
    poles: of(world.poles?.states.map((p) => (mirror ? p.dod : p))),
    vehicles: of(world.vehicles?.states.map((v) => (mirror ? v.pos.map(Math.fround) : v))),
    detail: of([...s.detail.houses].map(([i, h]) => [i, h.poses])),
    track: of(...groundTrack.list.flatMap((t) => [t.peak, t.dose, t.state])),
    ...(typeof terrain === "object" ? { roughness: of(terrain.version, terrain.lnZ0, ...terrain.eff) } : {}),
  };
}

/** Run it as the app does, frame by frame, with its mirror; a check every `every` s. */
export function checks(kit: Kit, seconds: number, every: number, focus?: { x: number; z: number }): Check[] {
  const sim = kit.makeSim();
  const host = new kit.SimHost(sim);
  const back: FromHost[] = [];
  const mirror = new kit.SimMirror((m: ToHost) => {
    const r = host.handle(m);
    if (r) back.push(structuredClone(r));
  }, sim.seed);
  if (focus) mirror.setDetailFocus(focus);
  mirror.receive(structuredClone(host.frame()));
  const out: Check[] = [];
  let next = every;
  while (sim.time < seconds - 1e-9) {
    mirror.advance(1 / 60);
    for (const r of back.splice(0)) mirror.receive(r);
    if (sim.time < next - 1e-9) continue;
    next += every;
    const parts = look(sim, false);
    for (const [k, v] of Object.entries(look(mirror, true))) parts[`mirror: ${k}`] = v;
    out.push({ t: sim.time, parts });
  }
  return out;
}
