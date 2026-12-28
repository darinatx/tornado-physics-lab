/**
 * Phase 15 validation: what Spec 04 v3.20's guard doesn't name. A heavy piece lies still on or against a standing part and something heavier comes down on it
 * or into it. Watched by the pass-through checker (its own geometry, IMP-01) at every step: neither may go through. The engine alone, in still air, so no
 * part ever fails: everything stands. Runs on the code of two commits (copy it into the other checkout). Records only.
 *   npx tsx scripts/validate-heavy-rest.ts <case,...> [n=400] [seed=1] [a hit's number: its path, step by step]
 * Cases: wall (leaning on a house's outside), inside (leaning on the inside of its walls, the roof gone), roof (on its slope), floor (a two-story home's upper floor),
 *   typed-wall, typed-roof (flat roofs, mobile homes), typed-floor (a framed building's upper floors, the roof gone); tree: as `wall`, `floor` with a tree top falling on it.
 */
import { DEBRIS_KINDS, sheet } from "../src/config/debris";
import type { DebrisKind } from "../src/config/debris";
import { TWO_STORY } from "../src/config/buildings";
import { IMPACT } from "../src/config/impacts";
import { createBlockBuilding } from "../src/core/blocks/damage";
import { blockToWorld, randomBlockSpec } from "../src/core/blocks/layout";
import { CELL } from "../src/core/blocks/types";
import type { BlockBuilding } from "../src/core/blocks/types";
import { createHouse } from "../src/core/damage/building";
import { upperPanels } from "../src/core/damage/layout";
import type { Building, FailureRecord } from "../src/core/damage/types";
import type { Piece } from "../src/core/debris/piece";
import { createRng } from "../src/core/math/rng";
import type { TornadoState } from "../src/core/wind/types";
import { randomHouseSpec, twoStorySpec } from "../src/sim/city";
import { HeavyDebris } from "../src/sim/heavyDebris";
import { PassThroughMonitor } from "../src/sim/passThrough";
import { initRapier } from "../src/sim/structureWorld";
import { SlowCrossings } from "./slow-crossings";

type V = { x: number; y: number; z: number };
type Q = [number, number, number, number];
const [cases = "wall", count = "400", from = "1", only] = process.argv.slice(2);
const trace = Number(only ?? -1);
const DT = 1 / 60;
const NOBODY = { id: -1, x: 0, z: 0 } as Building;
const FAIL = { part: "roofBay", index: 0, time: 0, load: 1, capacity: 1, mph: 100, sign: 1, wind: { x: 45, y: 0, z: 0 } } as unknown as FailureRecord;
const air: TornadoState = { center: { x: 0, z: 0 }, velocity: { x: 0, z: 0 }, vMax: 1, rMax: 1e6, alpha: 0.6, inflowRatio: 0, inflowDepth: 50, updraftMax: 0, overshoot: 1, zPeak: 20, rotation: 1, tunnel: { u10: 0, dirDeg: 0, w: 0, deficit: 0 } };
await initRapier();

const mul = (a: Q, b: Q): Q => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const about = (axis: V, a: number): Q => [axis.x * Math.sin(a / 2), axis.y * Math.sin(a / 2), axis.z * Math.sin(a / 2), Math.cos(a / 2)];
const Y = { x: 0, y: 1, z: 0 };
let id = 1;
const piece = (def: Piece["def"], kind: DebrisKind, pos: V, vel: V, q: Q): Piece =>
  ({ id: id++, kind, def, pos: { ...pos }, vel: { ...vel }, q: [...q], spin: 1, resting: false, snagged: false, snagDir: null, bornAt: 0, restedAt: Infinity, represents: 1, color: 0, sourceId: -1, maxWindMet: 0, liftOn: false, liftRoll: 0, gust: { x: 0, y: 0, z: 0 }, rigid: true }) as unknown as Piece;
const LIES: DebrisKind[] = ["wallPanel", "roofPanel", "deckSheet", "garageDoor"];
const HITS: [string, Piece["def"], DebrisKind][] = [
  ["roof section 250 kg", DEBRIS_KINDS.roofPanel, "roofPanel"],
  ["rooftop unit 600 kg", DEBRIS_KINDS.rooftopUnit, "rooftopUnit"],
  ["masonry 1.5 t", sheet("Masonry", 2.4, 2, 0.3, 1500), "wallPanel"],
  ["concrete panel 4 t", sheet("Concrete wall panel", 4, 2.4, 0.2, 4000), "wallPanel"],
];

for (const what of cases.split(",")) {
  const rng = createRng(1000 * Number(from) + what.length * 7 + what.charCodeAt(what.length - 1));
  const n = Number(count);
  const t0 = performance.now();
  const found: string[] = [];
  let bad = 0;
  let badHit = 0;
  let kept = 0;
  let deepest = 0;
  let struck = 0;
  let slowly = 0;
  const sunk: [number, number, number][] = [];
  for (let k = 0; k < n; k++) {
    const yaw = rng() * 2 * Math.PI;
    let house: Building | null = null;
    let block: BlockBuilding | null = null;
    if (what.startsWith("typed")) {
      const types = what === "typed-floor" ? (["midRise"] as const) : (["bigBox", "stripMall", "midRise", "singleWide", "apartments", "schoolWing", "warehouse"] as const);
      block = createBlockBuilding({ ...randomBlockSpec(types[k % types.length]!, 100_000 + (k % 9), createRng(k + 1), 0, 0, yaw) });
      if (what === "typed-floor") block.cells.forEach((c, i) => c.story === 0 && (block!.cellState[i] = CELL.roof | CELL.deck | CELL.cover | CELL.hvac));
    } else {
      const two = what === "floor";
      const r = createRng(k + 1);
      const spec = { ...randomHouseSpec(0, r, 0, 0, yaw, "standard"), yaw, hasGarage: true };
      house = createHouse(two ? { ...twoStorySpec(spec, r), width: 12, depth: 10, roofRise: 2.2 } : { ...spec, width: 14, depth: 11, wallHeight: 3, roofRise: 2 }, r);
      if (two) for (let i = 0; i < upperPanels(house); i++) house.panels[i]!.failed = FAIL;
      if (two || what === "inside") house.bays.forEach((b) => (b.failed = FAIL));
      if (two || what === "inside") house.sections.forEach((s) => ((s as { deck: unknown }).deck = FAIL));
    }
    const b = (house ?? block)!;
    const world = (x: number, y: number, z: number): V => (block ? blockToWorld(block, x, y, z) : { x: x * Math.cos(yaw) + z * Math.sin(yaw), y, z: -x * Math.sin(yaw) + z * Math.cos(yaw) });
    const turn = about(Y, yaw);
    const lies = LIES[Math.floor(rng() * LIES.length)]!;
    const def = DEBRIS_KINDS[lies];
    const [L, W, T] = [def.dims[0]!, def.dims[1]!, def.dims[2]!];
    // Where it lies, in the building's frame: middle, turn, and the way from it into the part.
    let at: V;
    let q: Q;
    let into: V;
    const wall = what === "wall" || what === "typed-wall" || what === "inside";
    if (wall) {
      const face = Math.floor(rng() * 4);
      const along = face % 2 === 0 ? b.depth : b.width;
      const half = (face % 2 === 0 ? b.width : b.depth) / 2;
      const base = block ? 0 : what === "inside" ? IMPACT.slabTop : 0;
      const lean = 0.15 + 0.35 * rng(); // from upright
      const side = what === "inside" ? -1 : 1;
      const u = (rng() - 0.5) * (along - L - 1.5);
      // Its width stands up, leaning toward the wall; middle that far out, 4 cm clear.
      const out = side * (0.04 + (W / 2) * Math.sin(lean) + (T / 2) * Math.cos(lean) + (what === "wall" ? 0.02 : 0));
      const y = base + (W / 2) * Math.cos(lean) + (T / 2) * Math.sin(lean) + 0.02;
      const [nx, nz] = [[1, 0], [0, 1], [-1, 0], [0, -1]][face]!;
      at = { x: nx! * (half + out) + (nx ? 0 : u), y, z: nz! * (half + out) + (nz ? 0 : u) };
      into = { x: -side * nx!, y: 0, z: -side * nz! };
      // length along the wall, width up and leaning in: local axes x = length, y = thickness, z = width
      const heading = Math.atan2(into.x, into.z); // turns +Z toward the wall
      q = mul(about(Y, heading), about({ x: 1, y: 0, z: 0 }, -(Math.PI / 2 - lean)));
    } else {
      const x = (rng() - 0.5) * (b.width - L - 1);
      let z = (rng() - 0.5) * (b.depth - W - 1);
      into = { x: 0, y: -1, z: 0 };
      q = about(Y, 0);
      if (what === "roof") {
        const k2 = house!.roofRise / (house!.depth / 2);
        z = Math.sign(z || 1) * (1 + rng() * 1.5);
        at = { x, y: IMPACT.slabTop + house!.wallHeight + house!.roofRise - k2 * Math.abs(z) + (T / 2 + 0.03) * Math.hypot(1, k2), z };
        q = about({ x: 1, y: 0, z: 0 }, Math.sign(z) * Math.atan(k2));
      } else if (what === "floor") at = { x, y: IMPACT.slabTop + TWO_STORY.storyHeight + T / 2 + 0.02, z };
      else if (what === "typed-floor") at = { x, y: block!.floorY + (block!.stories - 1) * block!.storyHeight + T / 2 + 0.02, z };
      else {
        const rise = block!.rise > 0 ? block!.rise * (1 - Math.abs(z) / (block!.depth / 2)) : 0;
        at = { x, y: block!.height + rise + T / 2 + 0.06, z };
        if (rise) q = about({ x: 1, y: 0, z: 0 }, Math.sign(z) * Math.atan(block!.rise / (block!.depth / 2)));
      }
    }
    const h = new HeavyDebris(house ? [house] : [], () => (house ? [house] : []), DT, block ? [block] : []);
    const p = piece(def, lies, world(at.x, at.y, at.z), { x: 0, y: 0, z: 0 }, mul(turn, q));
    h.take(p, NOBODY, 0);
    const mon = new PassThroughMonitor(house ? [house] : [], block ? [block] : []);
    const slow = new SlowCrossings(house ? [house] : []);
    let time = 0;
    const all: Piece[] = [p];
    const step = () => {
      h.step(air, "open", (time += DT));
      const things = all.map((o) => ({ key: `${o.id}`, source: "debris", label: o.def.label, pos: { ...o.pos } }));
      mon.observe(time, things);
      slow.observe(time, things);
    };
    mon.observe(0, [{ key: `${p.id}`, source: "debris", label: p.def.label, pos: p.pos }]);
    for (let i = 0; i < 75; i++) step();
    if (mon.violations.length) {
      found.push(`#${k} settling: ${lies} ${mon.violations[0]!.kind} (${mon.violations[0]!.detail})`);
      bad++;
      h.dispose();
      continue;
    }
    kept++;
    // Something heavier into its middle, from 2 to 40 m/s, up to 50° off straight.
    const [name, hd, hk] = HITS[Math.floor(rng() * HITS.length)]!;
    const v = 2 * Math.pow(20, rng());
    const w = world(into.x, 0, into.z);
    const o0 = world(0, 0, 0);
    const n0 = { x: w.x - o0.x, y: into.y, z: w.z - o0.z };
    const off = { x: (rng() - 0.5) * 1.6, y: wall ? -rng() * 0.8 : 0, z: (rng() - 0.5) * 1.6 };
    let d = { x: n0.x + off.x, y: n0.y + off.y, z: n0.z + off.z };
    const l = Math.hypot(d.x, d.y, d.z);
    d = { x: d.x / l, y: d.y / l, z: d.z / l };
    const gap = Math.hypot(...(hd.dims as readonly number[])) / 2 + Math.hypot(L, W) / 4 + 0.6;
    const c = all[0]!.pos;
    const start = { x: c.x - d.x * gap, y: Math.max(c.y - d.y * gap, 0.4), z: c.z - d.z * gap };
    const spin = [rng() - 0.5, rng() - 0.5, rng() - 0.5, rng() - 0.5] as Q;
    const m = Math.hypot(...spin);
    const hit = piece(hd, hk, start, { x: d.x * v, y: d.y * v, z: d.z * v }, spin.map((x) => x / m) as Q);
    all.push(hit);
    h.take(hit, NOBODY, time);
    mon.observe(time, [{ key: `${hit.id}`, source: "debris", label: hit.def.label, pos: hit.pos }]);
    const was = { ...p.pos };
    let moved = 0;
    let under = 0; // how far its middle gets past the floor's or the roof's surface (a house's), and for how many steps
    let below = 0;
    let last = 0;
    /** How far a middle is past the part it lay on, m: into a closed building (its roof and walls all stand), or under the upper floor. */
    const past = (o: V): number => {
      const x = Math.abs(o.x * Math.cos(yaw) - o.z * Math.sin(yaw));
      const z = Math.abs(o.x * Math.sin(yaw) + o.z * Math.cos(yaw));
      const side = Math.min(b.width / 2 - x, b.depth / 2 - z);
      if (side <= 0 || what === "inside" || what === "typed-floor") return 0;
      if (what === "floor") return Math.max(0, IMPACT.slabTop + TWO_STORY.storyHeight - o.y);
      const [eave, rise] = house ? [IMPACT.slabTop + house.wallHeight, house.roofRise] : [block!.height, block!.rise];
      const k2 = rise / (b.depth / 2);
      return Math.max(0, Math.min(side, (eave + rise - k2 * z - o.y) / Math.hypot(1, k2)));
    };
    const path: string[] = []; // its middle, height by step: `trace=<k>`
    for (let i = 0; i < 75; i++) {
      step();
      if (k === trace) path.push(`${i}: ${p.pos.x.toFixed(3)},${p.pos.y.toFixed(3)},${p.pos.z.toFixed(3)} at ${Math.hypot(p.vel.x, p.vel.y, p.vel.z).toFixed(2)} m/s`);
      const d = past(p.pos);
      if (d > 0) {
        under = Math.max(under, d);
        below++;
      }
      last = d;
      moved = Math.max(moved, Math.hypot(p.pos.x - was.x, p.pos.y - was.y, p.pos.z - was.z));
    }
    if (moved > 0.02) struck++;
    if (under > 0.02) {
      sunk.push([under, below, last]);
      if (trace === -2) console.log(`   #${k}: ${(100 * under).toFixed(0)} cm at most, ${(100 * last).toFixed(0)} cm at the end, ${lies} under ${name} at ${v.toFixed(1)} m/s; the checker reported ${mon.violations.length}${block ? `; ${block.type}` : ""}`);
    }
    if (k === trace) console.log(`#${k}, yaw ${yaw}: from ${was.x.toFixed(3)},${was.y.toFixed(3)},${was.z.toFixed(3)}\n${path.join("\n")}`);
    const mine = mon.violations.filter((x) => x.key === `${p.id}` && x.kind !== "below ground");
    const its = mon.violations.filter((x) => x.key === `${hit.id}` && x.kind !== "below ground");
    if (mine.length) bad++;
    if (slow.found.length) slowly++;
    if (its.length) badHit++;
    for (const x of mon.violations) if (x.kind === "below ground") deepest = Math.max(deepest, parseFloat(x.detail));
    for (const [who, list] of [["the piece that lay there", mine], ["what hit it", its]] as const)
      if (list.length) found.push(`#${k}: ${who} ${list[0]!.kind} (${list[0]!.detail}) at ${(list[0]!.time - 75 * DT).toFixed(2)} s after, ${list.length} reports; ${lies} hit by ${name} at ${v.toFixed(1)} m/s${block ? `, ${block.type}` : ""}, ended at ${(who === "what hit it" ? hit : p).pos.y.toFixed(2)} m up`);
    h.dispose();
  }
  // (how far off its middle a rest piece is from where the checker calls it through is not told: only crossings by more than 2 cm on both sides)
  console.log(`${what}: ${kept} of ${n} settled, ${struck} of them moved by the hit; went through: ${bad} that lay there, ${badHit} that hit; by the check for slow crossings ${slowly} of the hits; deepest under bare ground ${deepest.toFixed(2)} m (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
  if (sunk.length) console.log(`   by this script's own geometry: ${sunk.length} got more than 2 cm past the surface with their middle, by ${(100 * sunk.map((q) => q[0]).sort((a, b) => a - b)[sunk.length >> 1]!).toFixed(0)} cm (median) to ${(100 * Math.max(...sunk.map((q) => q[0]))).toFixed(0)} cm; still there at the end, 1.2 s later: ${sunk.filter((q) => q[2] > 0.02).length}`);
  for (const f of found.slice(0, 12)) console.log(`   ${f}`);
}
process.exit(0);
