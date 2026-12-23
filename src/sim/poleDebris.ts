/**
 * A broken pole's fall (Spec 23 §Rows): hinged at the groundline as a rigid body in the heavy-debris world
 * where it reaches a building or a vehicle, laid on the ground where it reaches none, as an uprooted tree
 * (Spec 15).
 */
import { HEAVY } from "../config/debris";
import { POLES } from "../config/poles";
import { VEHICLES } from "../config/vehicles";
import type { BlockBuilding } from "../core/blocks/types";
import type { Building } from "../core/damage/types";
import type { DebrisField } from "../core/debris/field";
import { poleMass } from "../core/poles/load";
import { poleSource, upright } from "../core/trees/debris";
import type { TreeBody } from "../core/trees/debris";
import type { TreeSpec } from "../core/trees/tree";
import type { PoleBreak, PoleStand } from "./poles";
import { axisAngle, bodyDef, fallReach, fallReachesBlock, mul } from "./treeDebris";
import type { TreeRoute } from "./treeDebris";
import type { VehicleYard } from "./vehicles";

/** Kept between a pole's fall and a vehicle it is laid beside (m). */
const CAR_CLEAR = 1;

/** The pole as a body: its whole length above ground, its arm's mass on it. */
export function poleBody(i: number, stand: Pick<PoleStand, "specs">): TreeBody {
  const p = stand.specs[i]!;
  return { tree: -1, pole: i, stemLen: POLES.height, stemDia: p.ground / Math.PI, stemMass: poleMass(p), crownFrom: 0, crownLen: 0, crownWidth: p.ground / Math.PI, crownMass: 0, crownCda: 0, pine: false };
}

export function shedPole(field: DebrisField, stand: PoleStand, b: PoleBreak, near: (x: number, z: number) => readonly Building[], vehicles: VehicleYard | null, detail?: TreeRoute, blocksNear?: (x: number, z: number) => readonly BlockBuilding[]): void {
  const p = stand.specs[b.index]!;
  const body = poleBody(b.index, stand);
  const src = poleSource(b.index);
  const r = body.stemDia / 2;
  const d = { x: Math.cos(b.dir), z: Math.sin(b.dir) };
  const q = upright(b.dir);
  const at = { x: p.x + r * d.x, y: 0, z: p.z + r * d.z };
  // The hinge axis: up × fall, the body's z.
  const axis = { x: d.z, y: 0, z: -d.x };
  // (Its reach as a tree's with no crown.)
  const like = { kind: "pine", dbh: body.stemDia, height: POLES.height, crownWidth: body.stemDia, x: p.x, z: p.z } as unknown as TreeSpec;
  const reached = fallReach(like, { fallDir: b.dir }, at, near);
  if (reached.length || (blocksNear && fallReachesBlock(like, { fallDir: b.dir }, at, blocksNear)) || (vehicles && reachesVehicle(vehicles, at, d))) {
    body.hinge = { at, axis };
    const w = HEAVY.toppleSpeed / POLES.height;
    const angVel = { x: axis.x * w, y: 0, z: axis.z * w };
    const to = detail ? reached.find((h) => detail.index(h) !== undefined) : undefined;
    const pos = { x: p.x, y: 0, z: p.z };
    const piece = field.shedTree("utilityPole", bodyDef("Power pole", body), pos, q, b.time, 1, src, { body, angVel, detail: to !== undefined });
    if (to && piece.rigid) detail!.send({ index: detail!.index(to)!, id: piece.id, body, pos: { ...pos }, q: [...q], vel: { x: 0, y: 0, z: 0 }, angVel }, piece);
    return;
  }
  const flat = mul(axisAngle(axis, Math.PI / 2), q);
  const pos = { x: at.x, y: r, z: at.z };
  stand.lay(b.index, pos, flat);
  field.shedTree("utilityPole", bodyDef("Power pole", body), pos, flat, b.time, 1, src, { body, lay: true });
}

function reachesVehicle(V: VehicleYard, at: { x: number; z: number }, d: { x: number; z: number }): boolean {
  return V.states.some((s, i) => {
    const dx = s.pos[0] - at.x;
    const dz = s.pos[2] - at.z;
    const v = VEHICLES[V.specs[i]!.kind];
    const reach = Math.hypot(v.length, v.width) / 2 + CAR_CLEAR;
    const along = dx * d.x + dz * d.z;
    return along > -reach && along < POLES.height + reach && Math.abs(-dx * d.z + dz * d.x) < reach;
  });
}
