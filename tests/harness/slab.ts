/** Which slab a piece of debris lies inside, if any (IMP-13). */
import { IMPACT } from "../../src/config/impacts";
import type { Building } from "../../src/core/damage/types";
import type { Vec3 } from "../../src/core/math/vec";
import { supportHeight, type Piece } from "../../src/core/debris/piece";
import { overSlab } from "../../src/core/impact/envelope";
import { stemProbes } from "../../src/core/trees/debris";

/** How far under a slab's top counts as inside it (m). */
export const INSIDE = 0.02;

/**
 * The house whose slab `p` lies over 2 cm inside, or null. An ordinary piece is read at its lowest
 * point under its centre. A tree's or top's position is only its stem's foot and its size is its
 * crown's, so it is read at nine points along the stem, as the pass-through checks do (TREE-08).
 */
export function insideSlab(p: Piece, near: (x: number, z: number) => readonly Building[]): Building | null {
  const at: Vec3[] = p.tree ? stemProbes(p.pos, p.q, p.tree.stemLen) : [{ x: p.pos.x, y: p.pos.y - supportHeight(p), z: p.pos.z }];
  for (const a of at) {
    if (a.y >= IMPACT.slabTop - INSIDE) continue;
    const b = near(a.x, a.z).find((h) => overSlab(h, a));
    if (b) return b;
  }
  return null;
}
