/**
 * Phase 14 validation: 30 s of an EF4 over a detail spot with a seed of one's own (the test runs seed 1), everything `detailSpot` checks (nothing through a building
 * or into a slab, no impossible values), and besides, twice a second, whether anything of the detailed houses that has stopped has nothing at it:
 *   - a light piece at rest (STR-42 lets a stuck one rest at once): nothing within 5 cm of its box on any side, and not on the ground;
 *   - a loose chunk asleep, or laid to rest as rubble (STR-41 makes it of a few boxes): nothing within 5 cm below or beside it.
 * One that is so for a second or more is told, with its height. Judged by the physics library's own overlap test, not by the engine's `lightSupported`.
 * And how many pieces there were for the ones that crossed something: separate ones, each counted once however long it flies.
 *   npx tsx scripts/validate-detail-rest.ts apartments|shops|homes mixed|houses <seed>
 */
import { supportHeight } from "../src/core/debris/piece";
import { PassThroughMonitor } from "../src/sim/passThrough";
import RAPIER from "../src/sim/rapier";
import { StructureWorld } from "../src/sim/structureWorld";
import { detailSpot } from "../tests/harness/detailSpot";
import type { SpotName } from "../tests/harness/detailSpot";
import { known } from "../tests/harness/sanity";

const [spot, town, seed] = [process.argv[2] as SpotName, process.argv[3] as "mixed" | "houses", Number(process.argv[4] ?? 2)];

/** Within this of a piece (m) is at it. */
const NEAR = 0.05;
const EVERY = 30;
interface Up { what: string; from: number; to: number; y: number; at: string }
const up = new Map<string, Up>();
const seen = { light: 0, chunks: 0 };
const note = (key: string, what: string, time: number, y: number, p: { x: number; y: number; z: number }) => {
  const u = up.get(key);
  if (u && time - u.to < (1.5 * EVERY) / 60) Object.assign(u, { to: time, y });
  else if (!u || u.to - u.from < 1) up.set(key, { what, from: time, to: time, y, at: `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})` });
};

/** Does this shape, here or `NEAR` to any side, touch anything but `own`? */
function touches(sw: StructureWorld, t: { x: number; y: number; z: number }, r: RAPIER.Rotation, shape: RAPIER.Shape, own: number, ways: readonly [number, number, number][]): boolean {
  let hit = false;
  for (const [x, y, z] of ways) {
    sw.world.intersectionsWithShape({ x: t.x + x * NEAR, y: t.y + y * NEAR, z: t.z + z * NEAR }, r, shape, (o) => {
      if (o.parent()?.handle === own) return true;
      hit = true;
      return false;
    });
    if (hit) return true;
  }
  return false;
}
const SIDES: readonly [number, number, number][] = [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];

/** Separate things that moved: pieces of the detailed houses, those of them that ever flew as light ones, and the town's debris; and all members there are. */
const moved = { members: new Set<string>(), light: new Set<string>(), town: new Set<string>() };
const all = new Map<number, number>();
const observe = PassThroughMonitor.prototype.observe;
PassThroughMonitor.prototype.observe = function (this: PassThroughMonitor, time, pieces, ...rest) {
  observe.call(this, time, pieces, ...rest);
  for (const p of pieces) (p.source === "member" ? moved.members : moved.town).add(p.key.replace(/^(\d+):.*/, "$1"));
};

let worlds = 0;
const ids = new WeakMap<StructureWorld, number>();
const real = StructureWorld.prototype.step;
StructureWorld.prototype.step = function (this: StructureWorld, ...a: Parameters<typeof real>) {
  real.apply(this, a);
  if (!ids.has(this)) ids.set(this, worlds++);
  for (const h of this.houses) {
    all.set(h.building.id, h.framing.members.length);
    for (const k of h.light.keys()) moved.light.add(`${h.building.id}:${k}`);
  }
  if (this.stepCount % EVERY) return;
  for (const h of this.houses) {
    if (h.frozen) continue;
    for (const [k, { piece: p }] of h.light) {
      if (!p.resting) continue;
      seen.light++;
      const y = p.pos.y - supportHeight(p);
      if (y < NEAR) continue;
      const [L, W, T] = p.def.dims;
      const box = new RAPIER.Cuboid(L / 2 + NEAR, T / 2 + NEAR, W / 2 + NEAR);
      if (touches(this, p.pos, { x: p.q[0], y: p.q[1], z: p.q[2], w: p.q[3] }, box, -1, [[0, 0, 0]])) continue;
      note(`${ids.get(this)}:${h.building.id}:l${k}`, `light ${p.def.label} (${p.def.mass.toFixed(1)} kg)`, this.time, y, p.pos);
    }
    const still: [number, string][] = [...h.rubble.keys()].map((k) => [k, "rubble"]);
    for (const k of h.groupBodies.keys()) if (this.world.getRigidBody(k).isSleeping()) still.push([k, "asleep"]);
    for (const [k, how] of still) {
      const b = this.world.getRigidBody(k);
      seen.chunks++;
      let held = false;
      for (let i = 0; i < b.numColliders() && !held; i++) {
        const c = b.collider(i);
        held = touches(this, c.translation(), c.rotation(), c.shape, k, SIDES);
      }
      if (held) continue;
      const m = (h.rubble.get(k) ?? h.groupBodies.get(k))!;
      note(`${ids.get(this)}:${h.building.id}:b${k}`, `${how} ${h.framing.members[m[0]!]!.kind} (${m.length} members, ${b.mass().toFixed(0)} kg)`, this.time, b.worldCom().y, b.worldCom());
    }
  }
};

const r = await detailSpot({ spot, town, seed });
const alarms = r.alarms.filter((a) => !known(a));
const long = [...up.values()].filter((u) => u.to - u.from >= 1 - 1e-9);
console.log(`${spot}, ${town} town, seed ${seed}: ${r.houses} houses, ${r.trees} trees handed in, ${r.checked.toLocaleString()} positions, ${r.simS.toFixed(0)} s in ${r.wallS.toFixed(0)} s, digest ${r.digest}`);
console.log(`  crossed ${JSON.stringify(r.crossed)} · underground ${JSON.stringify(r.under)} · in slabs ${JSON.stringify(r.sunk)}, trees ${r.treesIn} · alarms ${JSON.stringify(alarms)}, known kinds ${r.alarms.length - alarms.length}`);
console.log(`  pieces: ${moved.members.size} of the detailed houses' ${[...all.values()].reduce((a, b) => a + b, 0)} moved, ${moved.light.size} of them as light ones; ${moved.town.size} of the town's debris`);
for (const e of r.examples) console.log(`    ${e}`);
console.log(`  at rest with nothing at it for 1 s or more: ${long.length} (looked at ${seen.light} light pieces and ${seen.chunks} chunks, all looks)`);
for (const u of long.sort((a, b) => b.to - b.from - (a.to - a.from)).slice(0, 10)) console.log(`    ${u.what} ${u.y.toFixed(2)} m up at ${u.at}, ${u.from.toFixed(1)} to ${u.to.toFixed(1)} s`);
process.exit(0);
