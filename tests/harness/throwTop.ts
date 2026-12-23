/**
 * A snapped tree top thrown at a building in a strong wind (Spec 15 TREE-08): the same throw for
 * the same building, seed and code. Returns each time a point of its stem ended a step on the
 * other side of a standing surface.
 */
import { TREES } from "../../src/config/trees";
import { clipBlock } from "../../src/core/blocks/contact";
import { BAY_GONE, CELL_GONE } from "../../src/core/blocks/types";
import type { BlockBuilding } from "../../src/core/blocks/types";
import type { Piece } from "../../src/core/debris/piece";
import { bodyMass, stemProbes, topBody } from "../../src/core/trees/debris";
import { crownBase, makeTree } from "../../src/core/trees/tree";
import type { TornadoState } from "../../src/core/wind/types";
import { HeavyDebris } from "../../src/sim/heavyDebris";
import { createRng } from "../../src/sim/rng";

const DT = 1 / 60;
const RAD = Math.PI / 180;

/** Every second seed's building has lost about a third of its wall bays and roof cells. `b` stands
 *  at the origin, unturned. */
export function throwTop(b: BlockBuilding, seed: number, air: TornadoState, steps = 75): string[] {
  const rng = createRng(seed);
  const r = (lo: number, hi: number) => lo + (hi - lo) * rng();
  if (seed % 2) {
    b.bays.forEach((_, i) => rng() < 0.3 && (b.bayState[i] = BAY_GONE));
    b.cells.forEach((_, i) => rng() < 0.3 && (b.cellState[i] = CELL_GONE));
    b.rev++;
  }
  const t = { ...makeTree(0, 0, 0, "hardwood", "lot", createRng(7)), dbh: r(0.2, 0.45), height: r(8, 13), crownWidth: r(5, 10) };
  const tree = topBody(0, t, { crownLeft: 1 - TREES.branchLoss, snapZ: crownBase(t) + r(0.2, 2) });
  // At a point of one face, from 16 m off, up to 40° from square on, falling onto it.
  const face = Math.floor(r(0, 4)) * 90 * RAD;
  const n = { x: Math.round(Math.cos(face)), z: Math.round(Math.sin(face)) };
  const u = r(-1, 1);
  const aim = { x: ((n.x + (n.x ? 0 : u)) * b.width) / 2, y: r(1.5, b.top), z: ((n.z + (n.z ? 0 : u)) * b.depth) / 2 };
  const v = r(12, 32);
  const to = face + 180 * RAD + r(-40, 40) * RAD;
  const dir = { x: Math.cos(to), z: Math.sin(to) };
  const mid = { x: aim.x - dir.x * 16, y: Math.max(6, aim.y + 4.9 * (16 / v) ** 2), z: aim.z - dir.z * 16 };
  // Its stem along its path, either end first, up to about 40° off.
  const s = rng() < 0.5 ? -1 : 1;
  const a = { x: dir.x * s + r(-0.6, 0.6), y: r(-0.6, 0.6), z: dir.z * s + r(-0.6, 0.6) };
  const l = Math.hypot(a.x, a.y, a.z);
  const ax = { x: a.x / l, y: a.y / l, z: a.z / l };
  const ql = Math.hypot(ax.z, ax.y, 1 + ax.x);
  const half = tree.stemLen / 2;
  const p = {
    id: 1, kind: "treeTop", def: { mass: bodyMass(tree), area: 1 }, tree,
    pos: { x: mid.x - ax.x * half, y: mid.y - ax.y * half, z: mid.z - ax.z * half },
    q: [0, -ax.z / ql, ax.y / ql, (1 + ax.x) / ql],
    vel: { x: dir.x * v, y: 0, z: dir.z * v },
    angVel: { x: r(-4, 4), y: r(-4, 4), z: r(-4, 4) },
    restedAt: Infinity, resting: false, grounded: false, rigid: true,
  } as unknown as Piece;
  const wind: TornadoState = { ...air, tunnel: { u10: r(35, 75), dirDeg: -to / RAD + r(-25, 25), w: r(0, 15), deficit: 0 } };
  const heavy = new HeavyDebris([], () => [], DT, [b]);
  heavy.take(p, { id: -1 }, 0);
  const crossed: string[] = [];
  let was = stemProbes(p.pos, p.q, tree.stemLen);
  for (let k = 1; k <= steps; k++) {
    heavy.step(wind, "open", k * DT);
    const now = stemProbes(p.pos, p.q, tree.stemLen);
    now.forEach((x, i) => {
      const c = clipBlock(b, was[i]!, x);
      if (c && c.surface.kind !== "opening") crossed.push(`${c.surface.kind} ${c.entering ? "in" : "out"}, point ${i}, step ${k}`);
    });
    was = now;
  }
  heavy.dispose();
  return crossed;
}
