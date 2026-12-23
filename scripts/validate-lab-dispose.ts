/**
 * Phase 13 validation (measurement only): LAB-11's pass on n lab houses (an EF3 direct hit, seed 3), then the lab is closed.
 * LAB-11 failed on that last step with 12 houses: "attempted to take ownership of Rust value while it was borrowed", from
 * `World.free`. This says which part of which world refuses, and whether anything threw inside the engine's step before.
 *   npx tsx scripts/validate-lab-dispose.ts [houses=12] [until=s, default the whole pass]
 */
import { createLocalBackend } from "../src/sim/detailBackend";
import { createLab } from "../src/sim/lab";
import { initRapier, StructureWorld } from "../src/sim/structureWorld";

await initRapier();
const n = Number(process.argv[2] ?? 12);
const until = Number(process.argv[3] ?? Infinity);

const { step, dispose } = StructureWorld.prototype;
let threw = 0;
StructureWorld.prototype.step = function (this: StructureWorld, ...a: Parameters<typeof step>) {
  try {
    return step.apply(this, a);
  } catch (e) {
    if (!threw++) console.log(`step threw at ${this.time.toFixed(2)} s, phase ${this.phase}: ${(e as Error).message}`);
    throw e;
  }
};
let asked = 0;
StructureWorld.prototype.dispose = function (this: StructureWorld) {
  asked++;
  const w = this.world as unknown as Record<string, { free?: () => void } | undefined>;
  for (const [name, part] of Object.entries(w)) {
    if (!part || typeof part.free !== "function") continue;
    const free = part.free.bind(part);
    part.free = () => {
      try {
        free();
      } catch (e) {
        console.log(`  world ${asked} at ${this.time.toFixed(2)} s, ${this.houses.length} houses: ${name}.free: ${(e as Error).message}`);
      }
    };
  }
  dispose.call(this);
};

const lab = await createLab(
  { houses: n, cls: "standard", surroundings: "neighborhood", seed: 3, donors: false },
  { kind: "pass", presetId: "ef3-strong", headingDeg: 0, offset: 0, lifecycle: "mature" },
  { detail: (_s, b) => createLocalBackend(b, 1), passThrough: false },
);
const s0 = lab.sim.snapshot.tornado;
const end = Math.min(until, (Math.hypot(s0.center.x, s0.center.z) + 255) / Math.hypot(s0.velocity.x, s0.velocity.z), lab.sim.snapshot.lifetime);
const t0 = performance.now();
while (lab.sim.time < end - 1e-9) lab.advance(0.25);
console.log(`${n} houses, ${lab.sim.time.toFixed(1)} s of pass in ${((performance.now() - t0) / 1000).toFixed(0)} s; closing the lab (worlds closed on the way: ${asked})`);
lab.dispose();
console.log(`closed: ${asked} worlds asked to close, ${threw} steps threw`);
process.exit(0);
