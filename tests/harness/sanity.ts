/**
 * The alarm for impossible values (Spec 08 v1.21, SIM-18): watches a run for hits, speeds and places nothing
 * physical explains. It only looks; the run is the same with and without it.
 *
 *   const alarm = new SanityMonitor(() => sim);
 *   const sim = createSim({ …, heavy: alarm.heavy }, seed, params, alarm.detail);   // (alarm.detail: with a detail zone)
 *   …each step: alarm.step(sim);
 *   expect(alarm.finish(sim)).toEqual([]);
 */
import { supportHeight } from "../../src/core/debris/piece";
import type { Piece } from "../../src/core/debris/piece";
import { blockPartsTouched, blockUnder } from "../../src/core/blocks/contact";
import { BAY, CELL } from "../../src/core/blocks/types";
import type { BlockBuilding } from "../../src/core/blocks/types";
import type { Building } from "../../src/core/damage/types";
import { floorUnder, halfExtentAlong, touchesPiece, touchesVehicle } from "../../src/core/impact/contact";
import { dirToWorld, housePartsTouched, housePartStands } from "../../src/core/impact/envelope";
import type { VehicleBox } from "../../src/core/impact/envelope";
import type { Vec3 } from "../../src/core/math/vec";
import { qrot } from "../../src/core/structure/framing";
import { HEAVY } from "../../src/config/debris";
import { VEHICLES } from "../../src/config/vehicles";
import type { VehicleDef } from "../../src/config/vehicles";
import { boxesOf } from "../../src/sim/vehicleBodies";
import { createLocalBackend } from "../../src/sim/detailBackend";
import type { DetailBackend } from "../../src/sim/detailBackend";
import type { DetailEngine } from "../../src/sim/detailZone";
import { createLocalHeavy } from "../../src/sim/heavyBackend";
import type { Sim } from "../../src/sim/loop";
import { STRUCT_DT } from "../../src/sim/structureWorld";
import type { TownHit } from "../../src/sim/structureWorld";
import type { SimConfig } from "../../src/sim/types";
import { isGenerated } from "../../src/sim/towns/townId";
import { wholeTown } from "../../src/sim/towns/whole";

/** Limits. Speeds in m/s, lengths in m. */
export const SANITY = {
  /** Nothing flies faster: the strongest wind measured near the ground is about 135 m/s (Bridge Creek 1999). */
  speed: 150,
  /** No hit is faster: two things at top speed don't meet head on in one wind. */
  hit: 200,
  /** A hit against the piece's own speed (its middle's and its ends') over the last steps: this many times, and this much more. */
  times: 2,
  more: 5,
  steps: 6,
  /** A piece just broken off, pushed out of a part of its own house it was still in: known up to this (BL-157; 6.7 seen). */
  pushOut: 10,
  /** Vehicles this deep into each other. */
  overlap: 0.25,
  /** Heavy pieces at rest with nothing at them: none this high, and at most this share over `low`. */
  hangs: 1,
  low: 0.3,
  share: 1 / 1000,
} as const;

/** What a body of the heavy engine was doing before a step. */
export interface Mover {
  label: string;
  mass: number;
  at: Vec3;
  speed: number;
  vehicle: boolean;
  /** How far from `at` it may be recorded to hit (m; default 3): a body in the detail engine is hit at any of its parts. */
  reach?: number;
  /** The house it broke off, while it may still be in its parts (`HEAVY.separationS`). */
  from?: number;
}

/** A body of the detail engine: a loose section, a tree, or a light piece. */
interface DetailBody {
  id: object;
  label: string;
  mass: number;
  at: Vec3;
  v: number;
  /** Speed of its middle plus its ends' (m/s). */
  own: number;
  size: number;
}

interface Body {
  mass: number;
  dims: readonly number[];
  vehicle?: object;
  p: Piece;
  source?: number;
  bornAt?: number;
  body: { linvel(): Vec3; angvel(): Vec3; translation(): Vec3 };
}

export class SanityMonitor {
  private readonly found = new Map<string, { n: number; worst: number; text: string }>();
  private readonly past = new WeakMap<object, number[]>();
  private readonly setOff = new WeakMap<Piece, number>();
  /** Hits by heavy pieces and vehicles looked at. */
  hits = 0;

  constructor(private readonly sim: () => Sim) {}

  /** The sim's own heavy engine, with each result looked over on its way to the sim. */
  readonly heavy: NonNullable<SimConfig["heavy"]> = (_seed, buildings, dt, town) => {
    const { world } = this.sim();
    const local = createLocalHeavy(buildings, dt, world.blocks, world.vehicles, isGenerated(town) ? wholeTown(town) : null);
    const { post, drain } = local;
    const before = new Map<number, { time: number; movers: Mover[] }>();
    // How fast each piece sets off: it may hit the part beside it in its first step.
    const debris = local.engine.debris;
    const take = debris.take.bind(debris);
    debris.take = (p, b, time) => {
      const [v, w] = [p.vel, p.angVel ?? { x: 0, y: 0, z: 0 }];
      this.setOff.set(p, Math.hypot(v.x, v.y, v.z) + (Math.hypot(w.x, w.y, w.z) * Math.hypot(...p.def.dims)) / 2);
      take(p, b, time);
    };
    local.post = (step) => {
      before.set(step.n, { time: step.time, movers: this.movers((debris as unknown as { bodies: Body[] }).bodies, step.time) });
      post(step);
    };
    local.drain = () => {
      const out = drain();
      for (const r of out) {
        const was = before.get(r.n);
        before.delete(r.n);
        if (was) for (const h of r.hits) this.hit(h, was.movers, was.time);
      }
      return out;
    };
    return local;
  };

  /** The sim's own detail engine, in this process (`initRapier()` first), each step looked over the same way: its loose
   *  sections, trees and light pieces, and their hits on the buildings around (SIM-18, v1.22). */
  readonly detail = (_seed: number, buildings: readonly Building[], _town: unknown, blocks: readonly BlockBuilding[]): DetailBackend & { engines: DetailEngine[] } => {
    const local = createLocalBackend(buildings, 1, blocks);
    const { post } = local;
    const drain = local.drain.bind(local);
    let kept: ReturnType<typeof drain> = [];
    local.post = (step) => {
      const time = this.sim()?.time ?? 0;
      const was = new Map(detailBodies(local.engines).map((b) => [b.id, b]));
      const movers = [...was.values()].map((b): Mover => {
        const past = this.past.get(b.id) ?? [];
        past.push(b.own);
        if (past.length > SANITY.steps) past.shift();
        this.past.set(b.id, past);
        return { label: b.label, mass: b.mass, at: b.at, speed: Math.max(...past), vehicle: false, reach: b.size + 3 };
      });
      this.trees += step.trees?.length ?? 0;
      post(step);
      for (const b of detailBodies(local.engines)) {
        this.speed(b.label, b.v, b.at, time);
        const a = was.get(b.id);
        if (a) this.jump(b.label, a.at, b.at, STRUCT_DT, time);
        this.members++;
      }
      const out = drain();
      for (const r of out) for (const h of r.townHits) this.hit({ ...h, label: `detail ${h.label}` }, movers, time);
      kept.push(...out);
    };
    local.drain = () => {
      const out = kept;
      kept = [];
      return out;
    };
    return local;
  };
  /** Bodies of the detail engine looked at, over all steps, and trees handed to it. */
  members = 0;
  trees = 0;

  private alarm(what: string, worst: number, text: string): void {
    const f = this.found.get(what);
    if (!f) this.found.set(what, { n: 1, worst, text });
    else {
      f.n++;
      if (!(worst <= f.worst)) Object.assign(f, { worst, text });
    }
  }

  private movers(bodies: readonly Body[], time: number): Mover[] {
    return bodies.map((h) => {
      const [v, w, at] = [h.body.linvel(), h.body.angvel(), h.body.translation()];
      const own = Math.hypot(v.x, v.y, v.z);
      this.speed(h.p.def.label, own, at, time);
      const past = this.past.get(h) ?? (this.setOff.has(h.p) ? [this.setOff.get(h.p)!] : []);
      past.push(own + (Math.hypot(w.x, w.y, w.z) * Math.hypot(...h.dims)) / 2);
      if (past.length > SANITY.steps) past.shift();
      this.past.set(h, past);
      return { label: h.p.def.label, mass: h.mass, at, speed: Math.max(...past), vehicle: !!h.vehicle, ...((h.source ?? -1) >= 0 && time - h.bornAt! < HEAVY.separationS ? { from: h.source! } : {}) };
    });
  }

  /** Something's speed and place. */
  speed(label: string, v: number, at: Vec3, time: number): void {
    if (!Number.isFinite(v + at.x + at.y + at.z)) this.alarm(`${label}: not a number`, Infinity, `${label} has a position or speed that isn't a number at ${time.toFixed(2)} s`);
    else if (v > SANITY.speed) this.alarm(`${label}: too fast`, v, `${label} at ${v.toFixed(0)} m/s at ${time.toFixed(2)} s, ${at.y.toFixed(1)} m up`);
  }

  /** Something's middle, a step apart: farther than anything flies in it, whatever its speed is said to be. */
  jump(label: string, a: Vec3, b: Vec3, dt: number, time: number): void {
    const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (d > SANITY.speed * dt) this.alarm(`${label}: jumps`, d, `${label} moves ${d.toFixed(1)} m in one step at ${time.toFixed(2)} s`);
  }

  /** A hit on a building, against what the thing that hit was doing. */
  hit(h: TownHit, movers: readonly Mover[], time: number): void {
    let own: Mover | null = null;
    // (Where it was a step before: a few meters off at most. Of two alike there, two equal roof sections, the faster.)
    for (const m of movers) {
      if (Math.abs(m.mass - h.mass) > 1e-6 * h.mass) continue;
      if (Math.hypot(m.at.x - h.point.x, m.at.y - h.point.y, m.at.z - h.point.z) < (m.reach ?? 3) && !(own && own.speed >= m.speed)) own = m;
    }
    if (!(h.vn <= SANITY.hit)) this.alarm(`${h.label}: impossible hit`, h.vn, `${h.label} hits building ${h.house} at ${h.vn.toFixed(0)} m/s at ${time.toFixed(2)} s`);
    if (!own) return;
    this.hits++;
    if (h.vn <= SANITY.times * own.speed + SANITY.more) return;
    const out = own.from === h.house && h.vn <= SANITY.pushOut;
    this.alarm(`${h.label}: ${out ? "pushed out of its own house" : "hits harder than it moves"}`, h.vn, `${h.label} hits building ${h.house} at ${h.vn.toFixed(0)} m/s at ${time.toFixed(2)} s, itself moving at ${own.speed.toFixed(1)}${out ? ", just broken off it" : ""}`);
  }

  /** After each of the sim's steps. */
  step(sim: Sim): void {
    for (const p of sim.debris.pieces) if (!p.hidden && !p.resting) this.speed(p.def.label, Math.hypot(p.vel.x, p.vel.y, p.vel.z), p.pos, sim.time);
  }

  /** At the end: what lies where it can't. Returns every alarm, a line each. */
  finish(sim: Sim): string[] {
    const V = sim.world.vehicles;
    const boxes = (V?.states ?? []).flatMap((s, i) => (s.time < Infinity ? V!.near(s.pos[0], s.pos[2], 10).filter((b) => b.id === i) : []));
    for (const a of boxes) for (const b of V!.near(a.pos.x, a.pos.z, 20)) if (b.id !== a.id && (b.id > a.id || !(V!.states[b.id]!.time < Infinity))) this.vehicles(a, b, VEHICLES[V!.specs[a.id]!.kind], VEHICLES[V!.specs[b.id]!.kind]);
    const { heavy, up } = hanging(sim);
    this.hangs(up.map((p) => ({ label: p.def.label, up: heightUnder(p) })), heavy);
    this.early("the sim", sim.world.missed);
    this.early("the heavy engine", sim._heavy?.()?.missed() ?? 0);
    return this.report();
  }

  /** Two vehicles near each other: by what is solid of them (one's nose may be under the other's bumper: Spec 23 v1.3). */
  vehicles(a: VehicleBox, b: VehicleBox, da: VehicleDef, db: VehicleDef): void {
    const solid = (v: VehicleBox, d: VehicleDef): VehicleBox[] =>
      boxesOf(d).map(({ c, h }) => {
        const o = qrot([...v.q], c);
        return { id: v.id, pos: { x: v.pos.x + o.x, y: v.pos.y + o.y, z: v.pos.z + o.z }, q: v.q, half: h };
      });
    const asPiece = (v: VehicleBox) => ({ pos: v.pos, q: v.q, def: { dims: [2 * v.half.x, 2 * v.half.z, 2 * v.half.y] } }) as unknown as Piece;
    if (solid(a, da).some((p) => solid(b, db).some((q) => touchesVehicle(asPiece(p), q, -SANITY.overlap)))) this.alarm("vehicles in one place", 0, `vehicles ${a.id} and ${b.id} are more than ${SANITY.overlap} m into each other`);
  }

  /** Pieces at rest with nothing at them, of `heavy` at rest in all. */
  hangs(list: readonly { label: string; up: number }[], heavy: number): void {
    for (const p of list) if (p.up > SANITY.hangs) this.alarm("hanging", p.up, `${p.label} hangs ${p.up.toFixed(1)} m up with nothing at it`);
    if (list.length > Math.max(1, SANITY.share * heavy)) this.alarm("hovering", list.length, `${list.length} of ${heavy} heavy pieces at rest hover over ${SANITY.low} m up with nothing at them`);
  }

  /** Questions about a place before its tile of a generated town was there (Spec 24, TOWN-23). */
  early(who: string, n: number): void {
    if (n) this.alarm(`${who}: too early`, n, `${who} asked ${n} times about places in tiles that hadn't joined`);
  }

  report(): string[] {
    return [...this.found.values()].map((f) => (f.n > 1 ? `${f.text} (the worst of ${f.n})` : f.text));
  }
}

/** Is an alarm one of the known problems that have a backlog item? They are counted and printed, not judged, until it is fixed: a detailed
 *  house's piece recorded as hitting harder than it moves (BL-091: read from the first step's impulse; over 200 m/s is never that),
 *  a rare pair of thrown vehicles come to rest in each other (BL-098, accepted: Spec 23), and a piece just broken off that is pushed
 *  out of a part of its own house it was still in (BL-157). */
export const known = (alarm: string): boolean => /^detail .* itself moving at/.test(alarm) || /^vehicles .* into each other/.test(alarm) || /, just broken off it( \(|$)/.test(alarm);

/** What moves in the detail engines, now: by its middle (center of mass). */
function detailBodies(engines: readonly DetailEngine[]): DetailBody[] {
  const out: DetailBody[] = [];
  for (const e of engines)
    for (const sw of e.worlds.values()) {
      sw.world.forEachActiveRigidBody((b) => {
        if (!b.isDynamic()) return;
        const id = sw.trees.get(b.handle) ?? [...sw.houses].map((h) => h.groupBodies.get(b.handle)).find((g) => g);
        if (!id) return;
        const [at, v, w, m] = [b.worldCom(), b.linvel(), b.angvel(), b.mass()];
        let size = 0;
        for (let i = 0; i < b.numColliders(); i++) {
          const c = b.collider(i).translation();
          size = Math.max(size, Math.hypot(c.x - at.x, c.y - at.y, c.z - at.z));
        }
        const o = sw.owner.get(b.collider(0).handle);
        const speed = Math.hypot(v.x, v.y, v.z);
        out.push({ id, label: `detail ${o ? o.house.framing.members[o.id]!.kind : "tree"}`, mass: m, at: { x: at.x, y: at.y, z: at.z }, v: speed, own: speed + Math.hypot(w.x, w.y, w.z) * Math.max(size, 0.5), size });
      });
      for (const h of sw.houses)
        for (const lp of h.light.values()) {
          const { pos, vel, def, resting } = lp.piece;
          if (!resting) out.push({ id: lp, label: `detail ${def.label}`, mass: def.mass, at: { ...pos }, v: Math.hypot(vel.x, vel.y, vel.z), own: Math.hypot(vel.x, vel.y, vel.z), size: def.dims[0] / 2 });
        }
    }
  return out;
}

const heightUnder = (p: Piece): number => p.pos.y - supportHeight(p);

const near = (p: Piece, b: { x: number; z: number; width: number; depth: number }): boolean => Math.hypot(b.x - p.pos.x, b.z - p.pos.z) < Math.hypot(b.width, b.depth) / 2 + 5;

/** On a floor, slab or roof of one of these, or against a part of one that still stands (a wreck holds nothing up). */
function onBuilding(p: Piece, houses: readonly Building[], blocks: readonly BlockBuilding[]): boolean {
  if (!houses.length && !blocks.length) return false;
  const at = { near: () => houses, blocksNear: () => blocks };
  if (p.pos.y - supportHeight(p) - Math.max(floorUnder(p, at), blockUnder(blocks, p.pos)?.y ?? 0) <= SANITY.low) return true;
  const half = (b: Building | BlockBuilding) => ({ x: halfExtentAlong(p, dirToWorld(b, { x: 1, y: 0, z: 0 })) + 0.1, y: supportHeight(p) + 0.1, z: halfExtentAlong(p, dirToWorld(b, { x: 0, y: 0, z: 1 })) + 0.1 });
  return houses.some((site) => {
    const b = site.detail && site.standIn ? site.standIn : site;
    return housePartsTouched(b, p.pos, half(b)).some((k) => housePartStands(b, k));
  }) || blocks.some((b) => blockPartsTouched(b, p.pos, half(b)).some((k) => blockPartStands(b, k)));
}

/** Does the part a key of `blockPartsTouched` names still stand? */
function blockPartStands(b: BlockBuilding, key: string): boolean {
  if (b.rolledAt >= 0) return false;
  const i = Number(key.slice(2));
  switch (key[0]) {
    case "r": return !(b.cellState[i]! & (b.cells[i]!.story ? CELL.roof : CELL.roof | CELL.deck));
    case "w": return !(b.bayState[i]! & BAY.wall);
    case "x": return !b.crossDown[i];
    case "s": return !b.spireDown;
    default: return true;
  }
}

/** The heavy pieces at rest, and those of them over `SANITY.low` up with nothing at them: no standing part of a building,
 *  vehicle, other heavy piece (at rest or not) or fallen tree, its crown included. */
export function hanging(sim: Sim): { heavy: number; up: Piece[] } {
  const { buildings, blocks, vehicles: V } = sim.world;
  const all = [...sim.debris.settled, ...sim.debris.pieces].filter((p) => !p.hidden && p.represents === 1 && (p.tree || p.def.mass >= HEAVY.minKg));
  const heavy = all.filter((p) => p.resting && !p.tree);
  const up = heavy
    .filter((p) => heightUnder(p) > SANITY.low)
    .filter((p) => !onBuilding(p, buildings.filter((b) => near(p, b)), blocks.filter((b) => near(p, b))))
    .filter((p) => !V?.near(p.pos.x, p.pos.z, 10).some((v) => touchesVehicle(p, v, 0.2)))
    .filter((p) => !all.some((q) => q !== p && (q.tree || Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z) < 15) && touchesPiece(p, q, 0.2)));
  return { heavy: heavy.length, up };
}
