/**
 * A fallen tree or tree top as a Rapier body (Spec 15 v1.2–v1.5): built the same way in the
 * heavy-debris world and in a detail zone's structure world.
 */
import RAPIER from "./rapier";
import type { Vec3 } from "../core/math/vec";
import { bodyMass, crownHull, crownVolume, stemBox } from "../core/trees/debris";
import type { TreeBody } from "../core/trees/debris";
import { TREE_GROUPS } from "./townColliders";

/** Rotate v by unit quaternion q. */
export function qrotV(q: { x: number; y: number; z: number; w: number }, v: Vec3): Vec3 {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return { x: v.x + q.w * tx + (q.y * tz - q.z * ty), y: v.y + q.w * ty + (q.z * tx - q.x * tz), z: v.z + q.w * tz + (q.x * ty - q.y * tx) };
}

/** Its contact part: dims (m) and missile family for a hit. */
export interface TreePart {
  dims: [number, number, number];
  family: "rod" | "compact";
}

/**
 * The hinge's formulation (Spec 15 v1.5, decision 19): each world uses the one that holds in it.
 * A multibody (reduced-coordinate) joint is exact, and in the heavy world, where the impulse
 * joint blew up under the crown's contacts with a house's planes. In a structure world the
 * multibody joint blew up instead, against a roof section freed under the crown (pressed between
 * it and the rafters), where the impulse joint holds.
 */
export type TreeJoint = "multibody" | "impulse";

export interface BuiltTree {
  body: RAPIER.RigidBody;
  colliders: RAPIER.Collider[];
  parts: Map<number, TreePart>;
  /** Stem corners and crown points in the body frame (its lowest point). */
  verts: Vec3[];
  /** The fixed body its hinge joins (null: free). A multibody's is never removed (Rapier 0.19
   *  panics removing a multibody's root); an impulse joint's goes with it. */
  anchor: RAPIER.RigidBody | null;
  mass: number;
}

export interface TreePose {
  pos: Vec3;
  q: readonly [number, number, number, number];
  vel: Vec3;
  angVel: Vec3;
}

/**
 * Build tree body `t` at `pose`: a stem cuboid and the crown's hull at their own densities, or,
 * for a top snapped in its crown, one hull of both with the two parts' mass properties
 * (decision 16); hinged to a fixed anchor by a multibody revolute joint where it has a hinge.
 */
export function buildTreeBody(
  world: RAPIER.World,
  t: TreeBody,
  pose: TreePose,
  o: { friction: number; restitution: number; softCcd: number; threshold: number; hooks: boolean; joint: TreeJoint },
): BuiltTree {
  const { pos, q } = pose;
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y, pos.z)
      .setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] })
      .setLinvel(pose.vel.x, pose.vel.y, pose.vel.z)
      .setAngvel(pose.angVel)
      .setSoftCcdPrediction(o.softCcd),
  );
  const stem = stemBox(t);
  const hull = crownHull(t);
  const colliders: RAPIER.Collider[] = [];
  const parts = new Map<number, TreePart>();
  const mass = bodyMass(t);
  const finish = (d: RAPIER.ColliderDesc) => {
    d.setFriction(o.friction)
      .setRestitution(o.restitution)
      .setCollisionGroups(TREE_GROUPS)
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(o.threshold);
    if (o.hooks) d.setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS);
    return d;
  };
  const shapes: { desc: RAPIER.ColliderDesc; density: number; part: TreePart }[] = [
    { desc: RAPIER.ColliderDesc.cuboid(stem.h.x, stem.h.y, stem.h.z).setTranslation(stem.c.x, stem.c.y, stem.c.z), density: t.stemMass / Math.max(8 * stem.h.x * stem.h.y * stem.h.z, 1e-6), part: { dims: [t.stemLen, t.stemDia, t.stemDia], family: "rod" } },
  ];
  const hullDesc = hull.length ? RAPIER.ColliderDesc.convexHull(new Float32Array(hull.flatMap((v) => [v.x, v.y, v.z]))) : null;
  if (hullDesc) shapes.push({ desc: hullDesc, density: t.crownMass / Math.max(crownVolume(t), 1e-6), part: { dims: [t.crownLen, t.crownWidth, t.crownWidth], family: "compact" } });
  const verts: Vec3[] = [...hull];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) verts.push({ x: stem.c.x + sx * stem.h.x, y: sy * stem.h.y, z: sz * stem.h.z });
  for (const sh of shapes) {
    const c = world.createCollider(finish(sh.desc.setDensity(sh.density)), body);
    colliders.push(c);
    parts.set(c.handle, sh.part);
  }
  // A top snapped in its crown: the crown runs the stem's length, so the stem lies inside the
  // crown's hull but for its thin tips. One hull of both (stem corners and crown points) is
  // then the same contact shape, with the two parts' mass, center of mass and inertia (Spec 15
  // v1.4, decision 16: one collider instead of two costs Rapier about half the pairs).
  if (hullDesc && t.crownFrom <= 0 && t.crownLen >= t.stemLen - 1e-6) {
    body.recomputeMassPropertiesFromColliders();
    const m = body.mass();
    const com = body.localCom();
    const inertia = body.principalInertia();
    const frame = body.principalInertiaLocalFrame();
    for (const c of colliders) world.removeCollider(c, false);
    colliders.length = 0;
    parts.clear();
    const one = world.createCollider(finish(RAPIER.ColliderDesc.convexHull(new Float32Array(verts.flatMap((v) => [v.x, v.y, v.z])))!.setDensity(0)), body);
    body.setAdditionalMassProperties(m, com, inertia, frame, true);
    body.recomputeMassPropertiesFromColliders();
    colliders.push(one);
    // It hits as the crown does (the stem's protruding tips are a stem diameter long).
    parts.set(one.handle, { dims: [t.crownLen, t.crownWidth, t.crownWidth], family: "compact" });
  }
  let anchor: RAPIER.RigidBody | null = null;
  if (t.hinge) {
    anchor = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(t.hinge.at.x, t.hinge.at.y, t.hinge.at.z).setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }));
    // The hinge in the tree's frame, and the axis (the same in both frames at the start).
    const inv = { x: -q[0], y: -q[1], z: -q[2], w: q[3] };
    const local = qrotV(inv, { x: t.hinge.at.x - pos.x, y: t.hinge.at.y - pos.y, z: t.hinge.at.z - pos.z });
    const axis = qrotV(inv, t.hinge.axis);
    const data = RAPIER.JointData.revolute({ x: 0, y: 0, z: 0 }, local, axis);
    if (o.joint === "impulse") {
      // Limits it never reaches keep it off Rapier 0.19.3's four-at-a-time joint solver, which forgets where a body's center
      // of mass is and sets four hinged trees metres back in one step (Spec 15, decision 29).
      (world.createImpulseJoint(data, anchor, body, true) as RAPIER.RevoluteImpulseJoint).setLimits(-Math.PI, Math.PI);
    }
    else world.createMultibodyJoint(data, anchor, body, true);
  }
  return { body, colliders, parts, verts, anchor, mass };
}
