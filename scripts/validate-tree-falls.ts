/**
 * Phase 15 validation: which way trees fall in a tornado's passage (Spec 15 TREE-06) with seeds the phase didn't use, against damage surveys. A plot of lot trees
 * (no town), the wind as the vortex and its suction vortices make it, nothing else. Runs on the code of two commits (copy it into the other checkout). Records only.
 *   npx tsx scripts/validate-tree-falls.ts <preset id,...> [seeds=11,12]
 * Told: how many fall; the line they converge on, in core radii from the track (+ = right side, where swirl and forward motion add) beside an idealized vortex's
 * (Holland et al. 2006, Beck & Dotzek 2010); and, where and when each fell, its distance from the center and the inflow angle of the vortex's own wind (from the
 * tangent, inward). Fallen trees at Joplin 2011 read an inflow of 0.3-0.5 of the swirl (NIST: 17-27 degrees) and of 2 (Godfrey et al. 2020: 63), Spec 01.
 */
import { PRESETS } from "../src/config/presets";
import { createRng } from "../src/core/math/rng";
import { makeTree } from "../src/core/trees/tree";
import type { TreeSpec } from "../src/core/trees/tree";
import type { TornadoState } from "../src/core/wind/types";
import { windAt } from "../src/core/wind/windField";
import { createSim } from "../src/sim/loop";
import { TreeStand } from "../src/sim/trees";

const [which = "ef2-cone,ef4-wedge", seeds = "11,12"] = process.argv.slice(2);

function line(rows: { z: number; w: number }[]) {
  let best = -1;
  let at = NaN;
  for (const { z: cut } of rows) {
    const score = rows.filter(({ z, w }) => (z < cut ? w > 0 : w < 0)).length;
    if (score > best) [best, at] = [score, cut];
  }
  return { at, agree: best / rows.length };
}

for (const id of which.split(","))
  for (const seed of seeds.split(",").map(Number)) {
    const pr = PRESETS.find((p) => p.id === id)!;
    const R = pr.params.rMax!;
    const v = pr.params.translationSpeed!;
    const rng = createRng(seed);
    const specs: TreeSpec[] = [];
    // (three rows deep in the wind's sense: every 60 m along the track, 1500 trees)
    const half = 2.5 * R;
    const across = Math.max(6, half / 125);
    for (let x = 0; x < 360; x += 60) for (let z = -half; z <= half; z += across) specs.push(makeTree(specs.length, x + rng() * 20, z + (rng() - 0.5) * across, rng() < 0.4 ? "pine" : "hardwood", "lot", rng));
    const stand = new TreeStand(specs);
    const sim = createSim({ buildings: false, multiVortex: true, start: { x: -3 * R - 200, z: 0 } }, seed, { ...pr.params, tUp: 0, tMature: 1e4, tRope: 0, heading: 0, turnRate: 0 });
    const track = sim.snapshot.groundTrack;
    track.update = track.updateVortices = () => {};
    const rows: { z: number; w: number }[] = [];
    const angles: number[] = [];
    const far: number[] = [];
    while (sim.snapshot.tornado.center.x < 3 * R + 560) {
      sim.advance(1 / 15);
      const s: TornadoState = sim.snapshot.tornado;
      stand.update(s, "suburban", sim.time, (h) => {
        if (h.event !== "uprooted" && h.event !== "snapped") return;
        const t = specs[h.index]!;
        const u = Math.hypot(h.wx, h.wz);
        rows.push({ z: t.z, w: h.wz / u });
        // the vortex's own wind there: without its forward motion
        const own = windAt({ x: t.x, y: 8, z: t.z }, { ...s, velocity: { x: 0, z: 0 } }, "suburban");
        const [dx, dz] = [t.x - s.center.x, t.z - s.center.z];
        const r = Math.hypot(dx, dz);
        far.push(r / R);
        angles.push((Math.atan2(-(own.x * dx + own.z * dz) / r, Math.abs(own.x * dz - own.z * dx) / r) * 180) / Math.PI);
      });
    }
    angles.sort((a, b) => a - b);
    far.sort((a, b) => a - b);
    const q = (f: number) => angles[Math.floor(f * (angles.length - 1))]?.toFixed(0);
    if (rows.length < 20) console.log(`${id} seed ${seed}: only ${rows.length} of ${specs.length} fell`);
    else {
      const c = line(rows);
      const toward = rows.filter((r) => r.z * r.w < 0).length / rows.length;
      console.log(`${id} seed ${seed}: ${rows.length} of ${specs.length} fell (${((100 * rows.length) / specs.length).toFixed(0)}%), ${(100 * toward).toFixed(0)}% toward the track; they converge ${(c.at / R).toFixed(2)} core radii to the right (${(100 * c.agree).toFixed(0)}% agree); inflow angle where they fell: median ${q(0.5)}°, middle half ${q(0.25)} to ${q(0.75)}°; median distance ${far[far.length >> 1]!.toFixed(2)} core radii`);
    }
    sim.dispose();
  }
process.exit(0);
