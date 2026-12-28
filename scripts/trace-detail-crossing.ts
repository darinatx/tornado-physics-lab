/**
 * Phase 14 validation: how a piece of a detailed house moved in the steps before it was found going through something, in a detail spot
 * (scripts/validate-detail-rest.ts tells which seeds have one): its place, the way it went in each step, and what the detail engine had it as.
 *   npx tsx scripts/trace-detail-crossing.ts apartments|shops|homes mixed|houses <seed> [piece, as "m9:247" …]
 */
import { PassThroughMonitor } from "../src/sim/passThrough";
import type { Tracked } from "../src/sim/passThrough";
import { StructureWorld } from "../src/sim/structureWorld";
import { detailSpot } from "../tests/harness/detailSpot";
import type { SpotName } from "../tests/harness/detailSpot";

const [spot, town, seed] = [process.argv[2] as SpotName, process.argv[3] as "mixed" | "houses", Number(process.argv[4] ?? 2)];
const step = StructureWorld.prototype.step;
const worlds = new Set<StructureWorld>();
StructureWorld.prototype.step = function (this: StructureWorld, ...a: Parameters<typeof step>) {
  worlds.add(this);
  step.apply(this, a);
};
type At = { t: number; x: number; y: number; z: number; as: string };
/** Pieces to describe at every step, not only at the crossing (keys after the seed). */
const watch = new Set(process.argv.slice(5));
const trail = new Map<string, At[]>();
const f = (n: number) => n.toFixed(2);

/** A house's place in the sim's list, "m9" → the building's ID. */
const owner = new Map<string, number>();

/** What the engine has this member as, now. */
function as(key: string): string {
  // (The key has the house's place in the sim's list; the engine's own houses are told apart by the building's ID.)
  const [house, member] = [owner.get(key.split(":")[0]!), Number(key.split(":")[1])];
  for (const sw of worlds)
    for (const h of sw.houses) {
      if (h.building.id !== house) continue;
      const lp = h.light.get(member);
      if (lp) return `a light piece, ${lp.piece.def.dims.map(f).join(" × ")} m, ${f(lp.piece.def.mass)} kg, ${f(Math.hypot(lp.piece.vel.x, lp.piece.vel.y, lp.piece.vel.z))} m/s, blocked ${!!lp.piece.blocked}, at rest ${!!lp.piece.resting}, stuck ${lp.stuck ?? 0}, tries ${lp.tries ?? 0}`;
      for (const [k, g] of h.groupBodies) {
        if (!g.includes(member)) continue;
        const b = sw.world.getRigidBody(k);
        const [v, w] = [b.linvel(), b.angvel()];
        return `part of a body of ${g.length} members, ${b.numColliders()} boxes, ${b.mass().toFixed(0)} kg, ${f(Math.hypot(v.x, v.y, v.z))} m/s, ${f(Math.hypot(w.x, w.y, w.z))} rad/s, asleep ${b.isSleeping()}, sweeps ${b.isCcdEnabled()}`;
      }
      return "standing, or gone from the engine";
    }
  return "not in the engine";
}

const observe = PassThroughMonitor.prototype.observe;
PassThroughMonitor.prototype.observe = function (this: PassThroughMonitor, time: number, pieces: readonly Tracked[], ...rest) {
  const n = this.violations.length;
  observe.call(this, time, pieces, ...rest);
  for (const p of pieces) {
    if (p.source !== "member") continue;
    owner.set(p.key.split(":")[0]!, p.own!);
    const l = trail.get(p.key) ?? trail.set(p.key, []).get(p.key)!;
    const q = l[l.length - 1];
    if (q && Math.hypot(p.pos.x - q.x, p.pos.y - q.y, p.pos.z - q.z) > 2) console.log(`JUMP ${p.key} ${p.label} ${f(Math.hypot(p.pos.x - q.x, p.pos.y - q.y, p.pos.z - q.z))} m in ${(time - q.t).toFixed(4)} s at ${f(time)} s: ${as(p.key)}`);
    l.push({ t: time, ...p.pos, as: watch.has(p.key) ? as(p.key) : "" });
    if (l.length > 8) l.shift();
  }
  for (const v of this.violations.slice(n)) {
    if (v.source !== "member" || v.kind === "below ground") continue;
    console.log(`\nCROSSING ${v.key} "${v.label}" ${v.kind} of #${v.house} at ${f(v.time)} s, local (${f(v.at.x)}, ${f(v.at.y)}, ${f(v.at.z)}): ${v.detail}\n  now ${as(v.key)}`);
    const l = trail.get(v.key) ?? [];
    l.forEach((p, i) => {
      const q = l[i - 1];
      console.log(`  ${p.t.toFixed(3)} s (${f(p.x)}, ${f(p.y)}, ${f(p.z)})${q ? `, went ${f(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z))} m` : ""}${p.as && `; ${p.as}`}`);
    });
  }
};

const r = await detailSpot({ spot, town, seed });
console.log(`\n${spot}, ${town}, seed ${seed}: digest ${r.digest}, crossed ${JSON.stringify(r.crossed)}, alarms ${JSON.stringify(r.alarms)}`);
process.exit(0);
