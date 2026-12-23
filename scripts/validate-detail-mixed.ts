/**
 * Phase 13 validation: the detail zone in the mixed town, which no test or pass of the phase ran together. Its houses are one-story, but
 * what comes off them flies at apartments, shops, two-story homes, poles and parked vehicles 30 to 45 m away.
 * An EF4 passes over the spot, with every moving piece, member, vehicle and pole checked at each debris step against every building's standing walls,
 * roofs, floors and slabs, the alarm on (SIM-18), and the detailed houses' members looked for inside parked vehicles
 * (the detail engine has none: Spec 23 doesn't say so).
 * It also measures BL-091: each hit the detail zone's rigid pieces are recorded to make on a neighbor's wall, against the speed the piece
 * lost there over three steps (as IMP-30 does for the heavy engine), and against its own speed.
 * When trees are handed to the detail engine is logged beside the first jump underground (BL-053's signature).
 *   npx tsx scripts/validate-detail-mixed.ts apartments|shops|homes [--houses] [--hinge=multibody]
 * --houses: the same pass over the houses-only town, to tell what the mixed town adds.
 * --hinge=multibody: trees in the detail engine on the other kind of hinge, BL-053's own control (`lab-passthrough.ts`).
 */
import { PRESETS } from "../src/config/presets";
import type { Piece } from "../src/core/debris/piece";
import { bodyPlates, stemProbes } from "../src/core/trees/debris";
import type { TreeBody } from "../src/core/trees/debris";
import { createLocalBackend } from "../src/sim/detailBackend";
import { createSim } from "../src/sim/loop";
import type { Sim } from "../src/sim/loop";
import { PassThroughMonitor } from "../src/sim/passThrough";
import type { Tracked } from "../src/sim/passThrough";
import { DetailHouse, initRapier, StructureWorld } from "../src/sim/structureWorld";
import { buildTreeBody } from "../src/sim/treeBody";
import { hanging, SanityMonitor } from "../tests/harness/sanity";

/** A detail spot with other kinds of building beside it, and how far north of it the track runs (m; east of the center the wind blows
 *  north, west of it south, south of it east). */
const SPOTS = {
  apartments: { x: -1057, z: -10, north: 0 }, // apartments 35 m south
  shops: { x: -319, z: -130, north: 100 }, // main-street buildings 30 m east, a mid-rise beside them
  homes: { x: -280, z: 985, north: -100 }, // the mobile home park 34 m west
} as const;
const spot = SPOTS[(process.argv[2] ?? "apartments") as keyof typeof SPOTS];
await initRapier();

// BL-091: look over the engine's shoulder. (`recordLightPoses` runs right before each physics step.)
interface V3 { x: number; y: number; z: number }
interface Body { handle: number; mass(): number; linvel(): V3; angvel(): V3; isDynamic(): boolean; numColliders(): number; collider(i: number): { translation(): V3 } }
interface Inside { world: { forEachActiveRigidBody(f: (b: Body) => void): void; getRigidBody(h: number): Body | null }; recordLightPoses(): void; recordTownHit(...a: unknown[]): void; townHits: { label: string; house: number; plane: number; vn: number; mass: number }[] }
const inside = StructureWorld.prototype as unknown as Inside;
const before = new WeakMap<object, Map<number, { v: V3; own: number }>>();
interface Hit { vn: number; own: number; lost?: number; mass: number; label: string; house: number; t: number; handle: number }
const open = new WeakMap<object, { handle: number; left: number; v0: V3; n: { x: number; z: number }; hit: Hit }[]>();
const hits: Hit[] = [];
const { recordLightPoses, recordTownHit } = inside;
inside.recordLightPoses = function (this: Inside) {
  const now = new Map<number, { v: V3; own: number }>();
  this.world.forEachActiveRigidBody((b) => {
    if (!b.isDynamic()) return;
    const [v, w] = [b.linvel(), b.angvel()];
    now.set(b.handle, { v, own: Math.hypot(v.x, v.y, v.z) + 1.5 * Math.hypot(w.x, w.y, w.z) });
  });
  before.set(this, now);
  const list = open.get(this) ?? [];
  open.set(this, list.filter((h) => {
    if (--h.left) return true;
    const b = this.world.getRigidBody(h.handle);
    if (!b) return false;
    const v = b.linvel();
    h.hit.lost = Math.abs((v.x - h.v0.x) * h.n.x + (v.z - h.v0.z) * h.n.z);
    return false;
  }));
  recordLightPoses.call(this);
};
inside.recordTownHit = function (this: Inside, ...a: unknown[]) {
  const n = this.townHits.length;
  recordTownHit.apply(this, a);
  const h = this.townHits[n];
  if (!h || h.plane > 3) return;
  const at = a[1] as V3;
  const found: Body[] = [];
  this.world.forEachActiveRigidBody((b) => {
    if (Math.abs(b.mass() - h.mass) > 1e-3 * h.mass) return;
    for (let i = 0; i < b.numColliders(); i++) {
      const c = b.collider(i).translation();
      if (Math.hypot(c.x - at.x, c.y - at.y, c.z - at.z) < 1e-6) found.push(b);
    }
  });
  const body = found[0];
  const was = body && before.get(this)!.get(body.handle);
  if (!was) return;
  const yaw = sim.world.buildings[h.house]!.yaw;
  const l = [[1, 0], [0, 1], [-1, 0], [0, -1]][h.plane]!;
  const hit: Hit = { vn: h.vn, own: was.own, mass: h.mass, label: h.label, house: h.house, t: sim.time, handle: body.handle };
  hits.push(hit);
  const list = open.get(this) ?? [];
  list.push({ handle: body.handle, left: 3, v0: was.v, n: { x: l[0]! * Math.cos(yaw) + l[1]! * Math.sin(yaw), z: -l[0]! * Math.sin(yaw) + l[1]! * Math.cos(yaw) }, hit });
  open.set(this, list);
};
const handed: number[] = [];
const proto = DetailHouse.prototype as unknown as { addTree(...a: unknown[]): unknown };
const { addTree } = proto;
const multibody = process.argv.includes("--hinge=multibody");
type Holder = { sw: { world: Parameters<typeof buildTreeBody>[0]; trees: Map<number, unknown> }; trees: Map<number, unknown> };
proto.addTree = function (this: unknown, ...a: unknown[]) {
  handed.push(sim.time);
  if (!multibody) return addTree.apply(this, a);
  const [id, tree, pose] = a as [number, TreeBody, Parameters<typeof buildTreeBody>[2]];
  const house = this as Holder;
  const built = buildTreeBody(house.sw.world, tree, pose, { friction: 0.6, restitution: 0.1, softCcd: 0.5, threshold: 500, hooks: false, joint: "multibody" });
  const rec = { id, house, tree, built, plates: bodyPlates(tree), reported: false };
  house.trees.set(built.body.handle, rec);
  house.sw.trees.set(built.body.handle, rec);
};
const housesOnly = process.argv.includes("--houses");
const p = PRESETS.find((q) => q.id === "ef4-typical")!.params;
const [rMax, speed] = [p.rMax!, p.translationSpeed!];
const alarm = new SanityMonitor(() => sim);
const sim: Sim = createSim(
  { town: housesOnly ? "houses" : "mixed", heavy: alarm.heavy, start: { x: spot.x - 1.6 * rMax, z: spot.z - spot.north }, stormWinds: true, multiVortex: true, lofting: true, area: { x: spot.x, z: spot.z, radius: 170 } },
  1,
  { ...p, tUp: 1, tMature: 300, heading: 0 },
  (_s, b, _t, blocks) => createLocalBackend(b, 1, blocks),
);
sim.setDetailFocus({ x: spot.x, z: spot.z });
const t0 = performance.now();
const { buildings, blocks } = sim.world;
const V = sim.world.vehicles;
const monitor = new PassThroughMonitor(buildings, blocks);
const inCars = new Map<string, { label: string; car: number; house: number; t: number; mass: number; steps: number; speed: number }>();
const lastAt = new Map<string, { x: number; y: number; z: number }>();
let detailed = 0;
const until = (3.2 * rMax) / speed;
while (sim.time < until) {
  sim.advance(1 / 60);
  const tracked: Tracked[] = [];
  for (const q of sim.debris.pieces as readonly Piece[]) {
    if (q.hidden || q.resting) continue;
    const own = { source: q.tree?.pole !== undefined ? "pole" : "debris", label: q.def.label, from: q.sourceId };
    if (q.tree) stemProbes(q.pos, q.q, q.tree.stemLen).forEach((pos, k) => tracked.push({ key: `${q.id}:${k}`, ...own, pos }));
    else tracked.push({ key: `${q.id}`, ...own, pos: q.pos });
  }
  V?.states.forEach((s, i) => {
    if (s.time !== Infinity && s.moving) tracked.push({ key: `v${i}`, source: "vehicle", label: V!.specs[i]!.kind, pos: { x: s.pos[0], y: s.pos[1], z: s.pos[2] } });
  });
  detailed = Math.max(detailed, sim.detail.houses.size);
  for (const [i, h] of sim.detail.houses) {
    const stamps = sim.detail.stamps.get(i)!;
    for (let m = 0; m < stamps.length; m++) {
      const o = m * 7;
      if (!stamps[m] || h.poses[o + 1]! < -1000) continue;
      const key = `m${i}:${m}`;
      const pos = { x: h.poses[o]!, y: h.poses[o + 1]!, z: h.poses[o + 2]! };
      const def = h.framing.members[m]!;
      tracked.push({ key, source: "member", label: def.kind, own: h.building.id, pos });
      const was = lastAt.get(key);
      lastAt.set(key, pos);
      for (const v of V?.near(pos.x, pos.z, 6) ?? []) {
        // (Its middle at least 0.2 m inside the vehicle's box, its top 0.3 m left out: a cabin is narrower.)
        const [a, b, c, w] = v.q as unknown as [number, number, number, number];
        const d = { x: pos.x - v.pos.x, y: pos.y - v.pos.y, z: pos.z - v.pos.z };
        const t = { x: 2 * (-b * d.z + c * d.y), y: 2 * (-c * d.x + a * d.z), z: 2 * (-a * d.y + b * d.x) };
        const l = { x: d.x + w * t.x + (-b * t.z + c * t.y), y: d.y + w * t.y + (-c * t.x + a * t.z), z: d.z + w * t.z + (-a * t.y + b * t.x) };
        if (Math.abs(l.x) > v.half.x - 0.2 || Math.abs(l.z) > v.half.z - 0.2 || l.y > v.half.y - 0.3 || l.y < -v.half.y) continue;
        const e = inCars.get(`${key}>${v.id}`) ?? { label: def.kind, car: v.id, house: i, t: sim.time, mass: (def as { mass?: number }).mass ?? NaN, steps: 0, speed: 0 };
        e.steps++;
        if (was) e.speed = Math.max(e.speed, 60 * Math.hypot(pos.x - was.x, pos.y - was.y, pos.z - was.z));
        inCars.set(`${key}>${v.id}`, e);
      }
    }
  }
  monitor.observe(sim.time, tracked);
  alarm.step(sim);
}
const s = monitor.summary(2);
console.log(`${process.argv[2] ?? "apartments"}: ${sim.time.toFixed(0)} s of storm in ${((performance.now() - t0) / 1000).toFixed(0)} s · ${detailed} houses in detail, worst DOD ${Math.max(...[...sim.detail.houses.values()].map((h) => h.building.dod))} · ${monitor.checked.toLocaleString()} positions checked`);
console.log("  other buildings damaged:", blocks.filter((b) => b.dod > 0).length, "of", blocks.length, "· hit by debris:", blocks.reduce((a, b) => a + b.impacts.length, 0) + " pending");
if (!Object.keys(s.counts).length) console.log("  pass-through: none");
for (const k of Object.keys(s.counts).sort()) console.log(`  ${k}: ${s.pieces[k]} pieces (${s.counts[k]} steps)`);
for (const v of s.examples) console.log(`    e.g. ${v.source} "${v.label}" (from #${v.from}) ${v.kind} of #${v.house} at ${v.time.toFixed(2)} s, local (${v.at.x.toFixed(2)}, ${v.at.y.toFixed(2)}, ${v.at.z.toFixed(2)}) · ${v.detail}`);
console.log("  alarm:", alarm.finish(sim), "· hanging:", hanging(sim).up.length);
const cars = [...inCars.values()];
console.log(`  members inside a vehicle: ${cars.length}, in ${new Set(cars.map((c) => c.car)).size} vehicles, of ${V?.specs.length ?? 0} here; still moving over 2 m/s there: ${cars.filter((c) => c.speed > 2).length}`);
// Members of one house in one vehicle within 0.1 s are a section: how many weigh what the heavy engine would stop (40 kg)?
const sections = new Map<string, number>();
for (const c of cars) if (c.speed > 2) sections.set(`${c.car}|${c.house}|${Math.floor(c.t * 10)}`, (sections.get(`${c.car}|${c.house}|${Math.floor(c.t * 10)}`) ?? 0) + (c.mass || 0));
console.log(`    together: ${sections.size} arrivals, ${[...sections.values()].filter((m) => m >= 40).length} of 40 kg or more, the heaviest ${Math.max(0, ...sections.values()).toFixed(0)} kg`);
for (const c of cars.sort((a, b) => b.speed - a.speed).slice(0, 5)) console.log(`    ${c.label} in vehicle ${c.car} (${V!.specs[c.car]!.kind}) for ${c.steps} steps, up to ${c.speed.toFixed(0)} m/s`);
const deep = monitor.violations.filter((v) => v.kind === "below ground" && parseFloat(v.detail) > 0.3).map((v) => v.time);
console.log(`  trees handed to the detail engine at ${handed.map((x) => x.toFixed(2)).join(", ") || "–"} s; first thing over 0.3 m underground at ${deep.length ? Math.min(...deep).toFixed(2) + " s" : "–"}`);
const { up } = hanging(sim);
for (const q of up) {
  const [d, b] = buildings.map((h) => [Math.hypot(h.x - q.pos.x, h.z - q.pos.z), h] as const).sort((x, y) => x[0] - y[0])[0]!;
  const typed = blocks.map((k) => [Math.hypot(k.x - q.pos.x, k.z - q.pos.z), k] as const).sort((x, y) => x[0] - y[0])[0];
  const tree = sim.world.trees?.specs.map((s) => Math.hypot(s.x - q.pos.x, s.z - q.pos.z)).sort((x, y) => x - y)[0];
  if (typed) console.log(`  hanging: ${typed[0].toFixed(1)} m from the middle of ${typed[1].type} #${typed[1].id} (DOD ${typed[1].dod}, ${typed[1].width.toFixed(0)} × ${typed[1].depth.toFixed(0)} m); nearest trunk ${tree?.toFixed(1)} m; at rest since ${q.restedAt.toFixed(1)} s`);
  console.log(`  hanging: ${q.def.label} ${q.def.mass.toFixed(0)} kg, middle ${q.pos.y.toFixed(1)} m up, ${d.toFixed(1)} m from house #${b.id} (DOD ${b.dod}${b.detail ? ", detailed" : ""}${b.sweep.failed ? ", swept" : ""})`);
}
const real = hits.filter((h) => (h.lost ?? 0) > 2);
const ratio = real.map((h) => h.vn / h.lost!).sort((a, b) => a - b);
const pct = (x: number) => (ratio.length ? ratio[Math.floor(x * ratio.length)]!.toFixed(2) : "–");
console.log(`  BL-091: ${hits.length} recorded hits on neighbors' walls; of the ${real.length} where the piece lost over 2 m/s, recorded ÷ lost: median ${pct(0.5)}, lowest tenth ${pct(0.1)}, highest tenth ${pct(0.9)} · harder than the piece moved (over 2× + 5 m/s): ${hits.filter((h) => h.vn > 2 * h.own + 5).length} · hardest ${Math.max(0, ...hits.map((h) => h.vn)).toFixed(0)} m/s`);
const wild = hits.filter((h) => h.vn > 2 * h.own + 5);
const by = new Map<string, Hit[]>();
for (const h of wild) by.set(`${h.label} ${h.handle}>${h.house}`, [...(by.get(`${h.label} ${h.handle}>${h.house}`) ?? []), h]);
console.log(`    those are ${by.size} pieces against a house; the worst:`);
for (const hs of [...by.values()].sort((a, b) => Math.max(...b.map((h) => h.vn)) - Math.max(...a.map((h) => h.vn))).slice(0, 6)) {
  const w = hs.reduce((a, b) => (b.vn > a.vn ? b : a));
  console.log(`      ${w.label} (${w.mass.toFixed(0)} kg) on #${buildings[w.house]!.id}: ${hs.length} hits from ${hs[0]!.t.toFixed(2)} to ${hs[hs.length - 1]!.t.toFixed(2)} s, up to ${w.vn.toFixed(0)} m/s while moving at ${w.own.toFixed(1)}`);
}
// The app's Reset closes the detail engine's worlds and starts again (LAB-11's crash, `validate-lab-dispose.ts`).
try {
  sim.reset();
  sim.setDetailFocus({ x: spot.x, z: spot.z });
  for (let i = 0; i < 60; i++) sim.advance(1 / 60);
  console.log(`  reset: fine, ${sim.detail.houses.size} houses in detail again after ${sim.time.toFixed(1)} s`);
} catch (e) {
  console.log(`  reset: FAILED: ${(e as Error).message}`);
}
process.exit(0);
