/** Checks of a farmstead (Spec 24, TOWN-58), at any angle: what is wrong with it, in words. */
import { doorsOf } from "../../src/sim/towns/tile";
import { homeStream } from "../../src/sim/towns/home";
import { blockToWorld } from "../../src/core/blocks/layout";
import type { Site } from "../../src/sim/towns/sites";
import type { VehicleSpec } from "../../src/sim/vehicles";
import { boxOfBlock, boxOfCar, boxOfPad, inBox, overlap } from "./lots";
import type { Box } from "./lots";

const wider = (b: Box, by: number): Box => ({ ...b, a: b.a + by, b: b.b + by });

export function farmFaults(s: Site, town: number, cars: readonly VehicleSpec[]): string[] {
  const out: string[] = [];
  const house = s.house!;
  const { blocks } = s;
  const walls = [house, ...blocks].map(boxOfBlock);
  const name = (k: number) => (k === 0 ? "house" : blocks[k - 1]!.type);
  const gravel = s.pads.filter((p) => p.kind === "gravel").map(boxOfPad);
  const walks = s.pads.filter((p) => p.walk).map(boxOfPad);
  walls.forEach((a, k) => {
    for (let q = k + 1; q < walls.length; q++) if (overlap(wider(a, 0.5), wider(walls[q]!, 0.5))) out.push(`${name(k)} on ${name(q)}`);
    if ([...gravel, ...walks].some((g) => overlap(a, g, 0.02))) out.push(`${name(k)} on the pavement`);
    for (const t of s.trees) if (inBox(a, t.x, t.z, 2)) out.push(`a tree in the ${name(k)}`);
    for (const c of cars) if (overlap(a, boxOfCar(c))) out.push(`a ${c.kind} in the ${name(k)}`);
  });
  for (const t of s.trees) if ([...gravel, ...walks].some((g) => inBox(g, t.x, t.z, 1))) out.push("a tree on the pavement");
  // All gravel hangs together, and the lane leaves it for the road.
  const seen = new Set([0]);
  for (const k of seen) gravel.forEach((g, q) => !seen.has(q) && overlap(wider(gravel[k]!, 0.05), g) && seen.add(q));
  if (seen.size < gravel.length) out.push("gravel by itself");
  const way = s.ways[0];
  if (s.ways.length !== 1 || !gravel.some((g) => inBox(g, way!.x, way!.z, 0.05))) out.push("no lane to the road");
  // Every large door opens onto gravel, bins stand beside it, a silo at a timber barn, and a walk leads to the front door.
  const on = (list: readonly Box[], p: { x: number; z: number }, more = 0) => list.some((g) => inBox(g, p.x, p.z, more));
  for (const b of blocks) {
    if (b.type === "towerSilo") {
      if (!blocks.some((o) => o.type === "barn" && overlap(wider(boxOfBlock(b), 2), boxOfBlock(o)))) out.push("a silo by itself");
    } else if (b.gate ? !on(gravel, b.gate.face === 3 ? blockToWorld(b, 0, 0, -b.depth / 2 - 1.5) : blockToWorld(b, b.width / 2 + 1.5, 0, 0)) : !gravel.some((g) => overlap(wider(boxOfBlock(b), 1), g))) out.push(`${b.type} away from the gravel`);
  }
  const { garage, door } = doorsOf(house, homeStream(town, house.id));
  if (!on(gravel, blockToWorld(house, garage.u, 0, -house.depth / 2 - 1))) out.push("no drive at the garage");
  if (!on(walks, blockToWorld(house, door, 0, -house.depth / 2 - 0.3))) out.push("no walk at the front door");
  if (!walks.some((w) => gravel.some((g) => overlap(wider(w, 0.05), g)))) out.push("a walk to nowhere");
  return out;
}
