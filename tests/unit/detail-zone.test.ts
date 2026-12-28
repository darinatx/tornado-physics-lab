import { beforeAll, describe, expect, test } from "vitest";
import type { BlockTypeId } from "../../src/config/blockTypes";
import { AIR_DENSITY, GRAVITY } from "../../src/config/atmosphere";
import { DETAIL } from "../../src/config/structure";
import { TWO_STORY } from "../../src/config/buildings";
import type { ConstructionClass } from "../../src/config/buildings";
import { IMPACT } from "../../src/config/impacts";
import { FLOOR_PLANE, ROOF_PLANE } from "../../src/core/blocks/contact";
import { createBlockBuilding } from "../../src/core/blocks/damage";
import { randomBlockSpec } from "../../src/core/blocks/layout";
import type { BlockBuilding } from "../../src/core/blocks/types";
import { createHouse } from "../../src/core/damage/building";
import type { Building } from "../../src/core/damage/types";
import { buildFraming, floorPlan } from "../../src/core/structure/framing";
import { solveLoadPath } from "../../src/core/structure/loadpath";
import { removedOnEntry, roofSectionOf, surveyDetail } from "../../src/core/structure/survey";
import type { Vec3 } from "../../src/core/math/vec";
import type { TornadoState } from "../../src/core/wind/types";
import { mphToMs } from "../../src/core/wind/efScale";
import { randomHouseSpec, twoStorySpec } from "../../src/sim/city";
import { ZoneSelector } from "../../src/sim/detailZone";
import { initRapier, StructureWorld } from "../../src/sim/structureWorld";
import type { WindSource } from "../../src/sim/structureWorld";
import { exactHouse } from "../houseHelpers";
import type RAPIER from "../../src/sim/rapier";
import { createRng } from "../../src/sim/rng";
import { SLAB_DEPTH } from "../../src/sim/townColliders";
import { supportHeight } from "../../src/core/debris/piece";

const fail = {} as never; // a failure record: only its presence matters here

function tornado(cx: number, vMax = 70, rMax = 100, vx = 20): TornadoState {
  return {
    center: { x: cx, z: 0 },
    velocity: { x: vx, z: 0 },
    vMax,
    rMax,
    alpha: 0.6,
    inflowRatio: 0.5,
    inflowDepth: 50,
    updraftMax: 20,
    overshoot: 1.3,
    zPeak: 50,
    rotation: 1,
  };
}

/** Houses every 10 m along the x axis. */
function row(n: number, x0 = -2000): Building[] {
  return Array.from({ length: n }, (_, i) => ({ x: x0 + i * 10, z: 0 }) as Building);
}

const steady = (mph: number, dirDeg = 0): WindSource => {
  const u = mphToMs(mph);
  const a = (dirDeg * Math.PI) / 180;
  return { at: () => ({ x: u * Math.cos(a), y: 0, z: -u * Math.sin(a) }), deficit: () => 0 };
};

beforeAll(async () => {
  await initRapier();
});

describe("Spec 09 slice B — detail zone", () => {
  test("STR-13: the houses around the chosen spot enter as the tornado nears, and leave for good once it has passed", () => {
    const houses = row(400);
    const focus = { x: 0, z: 0 };
    const chosen = new Set(
      houses
        .map((b, i) => [Math.abs(b.x), i] as const)
        .sort((p, q) => p[0] - q[0] || p[1] - q[1])
        .slice(0, DETAIL.maxHouses)
        .map(([, i]) => i),
    );
    const run = () => {
      const sel = new ZoneSelector();
      const hist: string[] = [];
      const entered = new Set<number>();
      for (let x = -1500; x < 1200; x += 10) {
        const s = tornado(x);
        const o = sel.update(s, houses, focus);
        hist.push(JSON.stringify(o));
        expect(o.enter.length).toBeLessThanOrEqual(DETAIL.maxEnterPerStep);
        expect(sel.active.size).toBeLessThanOrEqual(DETAIL.maxHouses);
        const enterR = DETAIL.enterRmax * s.rMax + DETAIL.enterLeadS * 20;
        for (const i of o.enter) {
          expect(chosen.has(i)).toBe(true); // only houses around the spot
          expect(Math.abs(houses[i]!.x - x)).toBeLessThan(enterR); // the tornado is near
          expect(entered.has(i)).toBe(false); // never re-enters
          entered.add(i);
        }
        // Nearest the tornado first.
        for (let k = 1; k < o.enter.length; k++) expect(Math.abs(houses[o.enter[k]!]!.x - x)).toBeGreaterThanOrEqual(Math.abs(houses[o.enter[k - 1]!]!.x - x));
        for (const i of o.exit) {
          const d = houses[i]!.x - x;
          expect(d < 0 && Math.abs(d) > DETAIL.exitRmax * s.rMax).toBe(true);
        }
      }
      expect(entered).toEqual(chosen); // every chosen house was detailed
      expect(sel.active.size).toBe(0); // and all left once the tornado passed
      return hist;
    };
    // Deterministic: the same tornado history gives the same zone history.
    expect(run()).toEqual(run());
    // No spot: no detail. Dissipated: everything leaves.
    expect(new ZoneSelector().update(tornado(0), houses, null).enter).toEqual([]);
    const sel = new ZoneSelector();
    for (let k = 0; k < 20; k++) sel.update(tornado(-100), houses, focus);
    expect(sel.active.size).toBeGreaterThan(0);
    sel.update(tornado(-100, 0), houses, focus);
    expect(sel.active.size).toBe(0);
  });

  test("STR-14: hand-off removes exactly the members of failed components", () => {
    const b = exactHouse();
    const f = buildFraming(b);
    expect(removedOnEntry(b, f).some(Boolean)).toBe(false); // undamaged: complete
    const d = exactHouse();
    d.panels[1]!.failed = fail;
    d.siding[4]!.failed = fail;
    const pane = d.panes[0]!;
    pane.failed = fail;
    const sec = d.sections[0]!;
    sec.cover = fail;
    d.coreRoom.failed = fail;
    const gone = removedOnEntry(d, f);
    const plan = floorPlan(d);
    for (const m of f.members) {
      let expected = false;
      if (m.panel === 1 && m.kind !== "sillPlate") expected = true; // the sill plate stays bolted down
      if (m.panel === 4 && m.kind === "siding") expected = true;
      if (m.panel === pane.panel && m.kind === "pane") expected = true;
      if (m.kind === "roofShingle") {
        const at = roofSectionOf(d, m);
        if (at.col === sec.col && at.slope === sec.slope && at.row === sec.row) expected = true;
      }
      if (m.wall !== undefined && plan[m.wall]!.core) expected = true;
      expect(gone[m.id], `${m.kind} ${m.id}`).toBe(expected);
    }
    // A swept slab enters empty.
    d.sweep.failed = fail;
    expect(removedOnEntry(d, f).every(Boolean)).toBe(true);
  });

  test("STR-14: the detailed house starts without the removed members; the rest stands or falls", () => {
    const d = exactHouse();
    d.siding[0]!.failed = fail;
    const f = buildFraming(d);
    const gone = removedOnEntry(d, f);
    const sw = new StructureWorld();
    const h = sw.addHouse(d, gone);
    for (const m of f.members) {
      if (gone[m.id]) {
        expect(h.lost[m.id]).toBe(true);
        expect(h.isAttached(m.id)).toBe(false);
      } else expect(h.isAttached(m.id)).toBe(true);
    }
    sw.dispose();
  });

  test("STR-15: envelope APC push rises as the deficit arrives, then vents; loose members feel the wind where they are", () => {
    const sw = new StructureWorld();
    const h = sw.addHouse(exactHouse());
    let deficit = 0;
    const asked: number[] = [];
    const src: WindSource = {
      at: (p) => {
        asked.push(p.y);
        return { x: 0, y: 0, z: 0 };
      },
      deficit: () => deficit,
    };
    for (let i = 0; i < 3; i++) sw.step(src); // starts in equilibrium with no deficit
    deficit = 400; // a sudden drop, below what the weakest connection needs: the house stays sealed
    for (let i = 0; i < 6; i++) sw.step(src); // 0.1 s: barely vented (sealed τ = 2 s)
    const early = h.apc;
    expect(early).toBeGreaterThan(350);
    expect(h.failures.length).toBe(0);
    for (let i = 0; i < 60 * 4; i++) sw.step(src);
    expect(h.apc).toBeLessThan(early * 0.2); // vented
    expect(h.apc).toBeGreaterThan(0);
    // A loose member: wind is sampled at its own height, not just at the roof.
    h.addContact(h.framing.members.find((m) => m.kind === "roofShingle")!.id, 0, 1e5, 0);
    asked.length = 0;
    for (let i = 0; i < 3; i++) sw.step({ ...src, at: (p) => (asked.push(p.y), { x: 1, y: 0, z: 0 }) });
    expect(asked.some((y) => Math.abs(y - h.building.roofHeight) > 0.05)).toBe(true);
    sw.dispose();
  });

  test("STR-16: survey DOD follows the member table", () => {
    const b = exactHouse();
    const f = buildFraming(b);
    const plan = floorPlan(b);
    const intact = f.connections.map(() => true);
    const att = () => f.members.map(() => true);
    const pos = (id: number) => f.members[id]!.pos;
    const lose = (a: boolean[], pred: (m: (typeof f.members)[number]) => boolean, share = 1) => {
      const ids = f.members.filter(pred).map((m) => m.id);
      for (const id of ids.slice(0, Math.ceil(ids.length * share))) a[id] = false;
      return a;
    };
    const dod = (a: boolean[], i = intact, p: (id: number) => typeof f.members[0]["pos"] | null = pos) => surveyDetail(b, f, a, i, p);
    expect(dod(att())).toBe(0);
    expect(dod(lose(att(), (m) => m.kind === "wallSheet", 0.01))).toBe(1);
    expect(dod(lose(att(), (m) => m.kind === "roofShingle", 0.01))).toBe(2);
    expect(dod(lose(att(), (m) => m.kind === "pane", 0.01))).toBe(3);
    expect(dod(lose(att(), (m) => m.kind === "roofShingle", 0.2))).toBe(4);
    expect(dod(lose(att(), (m) => m.kind === "garageDoor"))).toBe(4);
    // DOD 5 (shifted house) isn't represented: lost anchorage alone doesn't raise the survey.
    const anchor = f.connections.find((c) => c.to === -1 && f.members[c.from]!.kind === "sillPlate")!;
    expect(dod(att(), intact.map((_, i) => i !== anchor.id))).toBe(0);
    expect(dod(lose(att(), (m) => m.kind === "rafterPair", 0.34))).toBe(6);
    expect(dod(lose(att(), (m) => m.kind === "wallFrame", 0.5))).toBe(7);
    const eight = lose(lose(att(), (m) => m.kind === "wallFrame", 0.75), (m) => m.kind === "partition" && !plan[m.wall!]!.core);
    expect(dod(eight)).toBe(8);
    // DOD 8 is "except small interior rooms": with the core room down too, the few exterior
    // stubs left standing make it DOD 9 (all walls collapsed), not 8.
    const stubs = lose(lose(att(), (m) => m.kind === "wallFrame", 0.9), (m) => m.kind === "partition");
    expect(dod(stubs)).toBe(9);
    // Under 75% of the frames down it stays DOD 7, core room or not.
    expect(dod(lose(lose(att(), (m) => m.kind === "wallFrame", 0.5), (m) => m.kind === "partition"))).toBe(7);
    expect(dod(lose(lose(att(), (m) => m.kind === "wallFrame"), (m) => m.kind === "partition"))).toBe(9);
    const none = f.members.map(() => false);
    expect(dod(none, intact, () => ({ x: 0, y: 0.5, z: 0 }))).toBe(9); // debris still on the slab
    expect(dod(none, intact, () => null)).toBe(10);
    // Sill plates still bolted down don't stop a slab from being swept clean.
    const sills = f.members.map((m) => m.kind === "sillPlate");
    expect(dod(sills, intact, (id) => (sills[id] ? f.members[id]!.pos : null))).toBe(10);
  });

  test("STR-17: a loose member from one house hits the next house and loads its connections", () => {
    const sw = new StructureWorld();
    const a = sw.addHouse(exactHouse());
    const nb = exactHouse();
    const b = sw.addHouse({ ...nb, x: 16 } as Building);
    // Wind only over house A, blowing toward B: anything touching B came from A.
    const src: WindSource = { at: (p) => (p.x < 8 ? { x: mphToMs(160), y: 0, z: 0 } : { x: 0, y: 0, z: 0 }), deficit: () => 0 };
    let hits = 0;
    const orig = b.addContact.bind(b);
    b.addContact = (id, x, y, z) => {
      if (b.isAttached(id)) hits++;
      orig(id, x, y, z);
    };
    for (let i = 0; i < 60 * 8 && hits === 0; i++) sw.step(src);
    expect(a.failures.length).toBeGreaterThan(0);
    expect(hits).toBeGreaterThan(0);
    sw.dispose();
  }, 120000);

  test("STR-19: below 35 mph with small APC nothing can fail, so skipping the solve changes nothing", () => {
    for (const cls of ["weak", "standard", "strong"] as ConstructionClass[]) {
      const b = { ...exactHouse(), cls } as Building;
      const sw = new StructureWorld();
      const h = sw.addHouse(b);
      for (let dir = 0; dir < 360; dir += 15) {
        const a = (dir * Math.PI) / 180;
        // This house's own calm threshold (its weakest connection after the variability).
        const u = mphToMs(DETAIL.calmMph * Math.sqrt(Math.min(1, h.framing.weakest)));
        const w = { x: u * Math.cos(a), y: 0, z: -u * Math.sin(a) };
        const ids = h.framing.members.map((m) => m.id);
        for (const local of [true, false]) {
          const res = solveLoadPath(h.framing, h.attachedForces(local, w, DETAIL.calmApcPa * h.framing.weakest), h.intact, ids, true);
          const relevant = res.failed.filter((c) => !!h.framing.connections[c]!.cladding === local);
          expect(relevant, `${cls} ${dir}°`).toEqual([]);
        }
      }
      sw.step(steady(DETAIL.calmMph * Math.sqrt(Math.min(1, h.framing.weakest)) - 1));
      expect(h.calmSkipped).toBe(true);
      sw.step(steady(DETAIL.calmMph + 10));
      expect(h.calmSkipped).toBe(false);
      sw.dispose();
    }
  });

  test("STR-20: light members hand off to the debris model without a jump; a torn-apart house keeps few rigid bodies", () => {
    const sw = new StructureWorld();
    const h = sw.addHouse(exactHouse());
    let src = steady(150, 30);
    let checked = 0;
    for (let i = 0; i < 60 * 12; i++) {
      if (i === 60 * 6) src = steady(0); // the tornado has passed
      // Members about to hand off: single-member light bodies.
      const before = new Map<number, { p: ReturnType<typeof h.memberPose>; v: { x: number; y: number; z: number }; w: number }>();
      for (const [handle, g] of h.groupBodies) {
        if (g.length !== 1) continue;
        const body = sw.world.getRigidBody(handle);
        const w = body.angvel();
        before.set(g[0]!, { p: h.memberPose(g[0]!), v: body.linvel(), w: Math.hypot(w.x, w.y, w.z) });
      }
      const lightBefore = new Set(h.light.keys());
      sw.step(src);
      for (const [id, { piece }] of h.light) {
        if (lightBefore.has(id) || !before.has(id)) continue;
        // Just handed off: one step's motion from where it was, same orientation, same speed.
        // (Small pieces near the ground may be laid flat: barely visible, and allowed.)
        if (piece.def.dims[0] < DETAIL.smallPieceM && piece.grounded) continue;
        // (A piece whose first step ran into something fixed was stopped there: a collision,
        // not the hand-off — Spec 10 v0.6.)
        if (piece.blocked) continue;
        const b = before.get(id)!;
        const a = h.memberPose(id);
        const dt = 1 / 60;
        const jump = Math.hypot(a.pos.x - b.p.pos.x - b.v.x * dt, a.pos.y - b.p.pos.y - b.v.y * dt, a.pos.z - b.p.pos.z - b.v.z * dt);
        // Allow one step of drag and gravity acceleration (semi-implicit: a·dt²).
        const vrel = mphToMs(150) + Math.hypot(b.v.x, b.v.y, b.v.z);
        const acc = (0.5 * 1.2 * piece.def.cda * vrel * vrel) / piece.def.mass + 9.81;
        // Its tumble rate on the debris model (a piece lifting off pitches about its ground edge,
        // which raises its center by up to half its length times the angle).
        const tumble = (0.6 * (mphToMs(150) + Math.hypot(b.v.x, b.v.y, b.v.z))) / piece.def.dims[0];
        expect(jump, `member ${id}`).toBeLessThan(0.02 + acc * dt * dt + b.w * dt * piece.def.dims[0] + (tumble * dt * piece.def.dims[0]) / 2);
        // Turned by no more than its own spin (as a body, or tumbling on the debris model).
        const dot = Math.min(1, Math.abs(a.q.reduce((s2, v, k) => s2 + v * b.p.q[k]!, 0)));
        expect(2 * Math.acos(dot)).toBeLessThan((b.w + tumble) * dt + 0.02);
        // Its new velocity is the body's, up to one step of acceleration (or zero at rest).
        if (!piece.resting) expect(Math.hypot(piece.vel.x - b.v.x, piece.vel.z - b.v.z)).toBeLessThan(acc * dt + b.w * piece.def.dims[0] + 0.5);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(50);
    expect(h.failures.length).toBeGreaterThan(200); // torn apart
    expect(h.groupBodies.size).toBeLessThan(60); // once the wind has passed
    sw.dispose();
  }, 300000);
  test("IMP-21: glass in a detailed house breaks by impact momentum above its threshold, whole pane at once", async () => {
    const { glassThreshold } = await import("../../src/core/impact/impact");
    const sw = new StructureWorld();
    const b = exactHouse();
    const h = sw.addHouse(b);
    const shard = h.framing.members.find((m) => m.kind === "pane")!;
    const paneIdx = b.panes.findIndex((q) => q.panel === shard.panel);
    const th = glassThreshold(b, paneIdx, "compact");
    const shards = h.framing.members.filter((m) => m.kind === "pane" && m.pane === shard.pane);
    expect(h.hitGlass(shard.id, th * 0.98, "compact")).toBe(false);
    expect(shards.every((m) => h.isAttached(m.id))).toBe(true);
    expect(h.hitGlass(shard.id, th * 1.02, "compact")).toBe(true);
    expect(shards.every((m) => !h.isAttached(m.id))).toBe(true);
    // Other panes are untouched.
    expect(h.framing.members.filter((m) => m.kind === "pane" && m.pane !== shard.pane).every((m) => h.isAttached(m.id))).toBe(true);
    sw.dispose();
  });
  test("IMP-20: town debris on a detailed house reaches the engine (pane breaks); stand-in hits are forwarded", async () => {
    const { DetailEngine } = await import("../../src/sim/detailZone");
    const { DetailStandIns } = await import("../../src/sim/detailStandIns");
    const { resolveImpact } = await import("../../src/core/impact/impact");
    const b = exactHouse();
    b.detail = true;
    // Town debris hits the detailed house's stand-in: the hit is queued there and forwarded.
    const s = new DetailStandIns();
    s.add(0, b, buildFraming(b));
    const pane = 0;
    const face = b.panels[b.panes[pane]!.panel]!.face;
    const hit = resolveImpact(b.standIn!, { kind: "pane", index: pane, face }, { label: "Shingle", family: "sheet", mass: 1, dims: [1, 0.33, 0.005] }, 15, createRng(1))!;
    expect(hit.impact.broke).toBe(true);
    b.standIn!.impacts.push(hit.impact);
    s.advance(0);
    expect(s.forward).toHaveLength(1);
    // The engine breaks that pane.
    const e = new DetailEngine([b]);
    const t = tornado(-5000);
    e.step({ n: 0, tornado: t, terrain: "open", enter: [{ index: 0, removed: [] }], exit: [] });
    for (let n = 1; n < 6; n++) e.step({ n, tornado: t, terrain: "open", enter: [], exit: [] });
    const h = e.houses.get(0)!;
    const shards = h.framing.members.filter((m) => m.kind === "pane" && m.panel === b.panes[pane]!.panel);
    expect(shards.every((m) => h.isAttached(m.id))).toBe(true);
    const q = s.forward[0]!.impact;
    e.step({ n: 6, tornado: t, terrain: "open", enter: [], exit: [], debrisHits: [{ index: 0, surface: q.surface, component: q.index, face: q.face, broke: q.broke, force: q.force }] });
    expect(shards.every((m) => !h.isAttached(m.id))).toBe(true);
    e.dispose();
  });
  test("STR-32: rubble with nothing left under it falls: a town house's roof and walls going, or its support removed any other way", async () => {
    const { DetailEngine } = await import("../../src/sim/detailZone");
    const { townState } = await import("../../src/sim/townColliders");
    /** A's rafters resting as rubble on town house B's roof; returns what the test needs. */
    const setup = () => {
      const a = exactHouse();
      const b = exactHouse();
      b.x = 20;
      b.id = 1;
      const e = new DetailEngine([a, b]);
      const t = tornado(-5000, 1);
      let n = 0;
      const step = (town?: ReturnType<typeof townState>[]) => e.step({ enter: n === 0 ? [{ index: 0, removed: [] }] : [], n: n++, tornado: t, terrain: "open", exit: [], town });
      step([townState(1, b)]);
      const h = e.houses.get(0)!;
      while (!h.complete) step();
      // Three of A's rafter pairs, set exactly over B's own rafters (same house, 20 m along),
      // 5 cm up: they rest there like a saddle and become rubble.
      const rafters = h.framing.members.filter((m) => m.kind === "rafterPair").sort((p, q) => p.pos.x - q.pos.x || p.pos.z - q.pos.z);
      const ids = rafters.slice(10, 13).map((m) => m.id);
      const orig = h.memberPose(ids[0]!).pos;
      const body = h.launch(ids, { x: b.x, y: 10, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 })!;
      const now = h.memberPose(ids[0]!).pos;
      const bt = body.translation();
      body.setTranslation({ x: bt.x + orig.x + b.x - now.x, y: bt.y + orig.y + 0.05 - now.y, z: bt.z + orig.z - now.z }, true);
      const handle = body.handle;
      for (let k = 0; k < 60 * 4 && !h.rubble.has(handle); k++) step();
      expect(h.rubble.has(handle)).toBe(true);
      const y0 = h.memberPose(ids[0]!).pos.y;
      expect(y0).toBeGreaterThan(b.wallHeight + 0.2); // on B's roof
      return { e, b, h, ids, y0, step };
    };
    // B's roof and walls go (every bay and panel): its stand-in is rebuilt without them, and
    // the rafters drop to the ground.
    {
      const { e, b, h, ids, y0, step } = setup();
      const gone = { part: "roofBay", index: 0, time: 0, load: 0, capacity: 0, mph: 0, sign: 0, wind: { x: 0, y: 0, z: 0 } } as const;
      b.bays.forEach((x) => (x.failed = { ...gone }));
      b.panels.forEach((x) => (x.failed = { ...gone, part: "wallPanel" }));
      step([townState(1, b)]);
      for (let k = 0; k < 60 * 3; k++) step();
      expect(h.memberPose(ids[0]!).pos.y).toBeLessThan(y0 - 1);
      e.dispose();
    }
    // The support goes without anything telling the rubble (here: B's colliders removed
    // straight from the world): its support check (4 times a second) finds nothing under it.
    {
      const { e, h, ids, y0, step } = setup();
      const sw = e.worldFor(0)!;
      for (const c of sw.townColliders.get(1)!) sw.world.removeCollider(c, false);
      for (let k = 0; k < 60 * 3; k++) step();
      expect(h.memberPose(ids[0]!).pos.y).toBeLessThan(y0 - 1);
      e.dispose();
    }
  }, 60000);

  test("STR-33: a house past its settle timeout freezes only once every piece is down and creeping, never in the air", async () => {
    const { DetailEngine } = await import("../../src/sim/detailZone");
    const a = exactHouse();
    const e = new DetailEngine([a]);
    const t = tornado(-5000, 1);
    let n = 0;
    const step = (exit: number[] = []) => e.step({ enter: n === 0 ? [{ index: 0, removed: [] }] : [], n: n++, tornado: t, terrain: "open", exit });
    step();
    const h = e.houses.get(0)!;
    while (!h.complete) step();
    // A wall frame thrown up at 15 m/s, spinning (~3 s in the air, then it topples and slides
    // flat), and the house leaves the zone with its settle timeout already over.
    const frame = h.framing.members.find((m) => m.kind === "wallFrame")!;
    h.launch([frame.id], { x: 0, y: 8, z: 30 }, { x: 0, y: 15, z: 0 }, { x: 0.5, y: 0, z: 0 });
    step([0]);
    h.releasedAt = -DETAIL.settleTimeout - 1;
    let frozenAt = -1;
    let downFor = 0;
    for (let k = 0; k < 60 * 15 && frozenAt < 0; k++) {
      const r = step();
      if (r.frozen.length) frozenAt = k;
      else downFor = h.unsettled() ? 0 : downFor + 1;
    }
    // It came down first and froze with nothing in the air or moving fast (after a second of
    // creeping, or sooner once everything rested): flat on the ground.
    expect(frozenAt).toBeGreaterThan(60 * 3);
    expect(downFor).toBeGreaterThan(0);
    expect(h.frozen).toBe(true);
    expect(h.memberPose(frame.id).pos.y).toBeLessThan(0.5);
    e.dispose();
  }, 60000);
  test("IMP-26: a light piece held against a town house's stand-in by the wind reports one hit, on arrival", async () => {
    const { buildTownColliders } = await import("../../src/sim/townColliders");
    const sw = new StructureWorld();
    const a = exactHouse();
    const h = sw.addHouse(a);
    // Town house B 200 m east (its west wall at x = 193), out of reach of A's own debris in 1 s.
    const b = exactHouse();
    b.x = 200;
    b.id = 1;
    for (const c of buildTownColliders(sw.world, b, sw.townPlaneOf)) sw.townHouseOf.set(c.handle, { x: b.x, z: b.z, index: 1 });
    sw.townNear = () => [b];
    const shard = h.framing.members.find((m) => m.kind === "pane")!;
    sw.step(steady(0));
    // Thrown at B's wall 1.5 m up, then held there by a 90 mph wind from the west.
    h.launch([shard.id], { x: 192.2, y: 1.5, z: 0 }, { x: 8, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    let hits = 0;
    let contacts = 0;
    for (let k = 0; k < 60; k++) {
      sw.step(steady(90));
      hits += sw.townHits.length;
      sw.townHits.length = 0;
      const p = [...h.light.values()].find((l) => l.members.includes(shard.id))?.piece;
      if (p?.blocked) contacts++;
    }
    expect(contacts).toBeGreaterThan(5); // it was held there, touching the wall many steps
    expect(hits).toBe(1);
    sw.dispose();
  }, 60000);
  test("IMP-31: a long light strip that comes down across a slab's edge moves only as fast as it flies, never set aside by half its length", async () => {
    const { buildTownColliders } = await import("../../src/sim/townColliders");
    const long = (m: { shapes: { size: number[] }[] }) => Math.max(...m.shapes.map((q) => Math.max(...q.size)));
    for (const [x, tilt] of [[7.8, 0.15], [7.8, -0.15], [8.5, 0], [7.4, -0.3]] as const) {
      const sw = new StructureWorld();
      const h = sw.addHouse(exactHouse());
      // A swept town house 200 m east: its slab's edge is at x = 207.3.
      const b = exactHouse();
      b.x = 200;
      b.id = 1;
      b.sweep.failed = {} as never;
      const cols = buildTownColliders(sw.world, b, sw.townPlaneOf);
      sw.townColliders.set(1, cols);
      for (const c of cols) sw.townHouseOf.set(c.handle, { x: b.x, z: b.z, index: 1, b });
      sw.townNear = () => [b];
      sw.step(steady(0));
      const strip = h.framing.members.filter((m) => m.mass < DETAIL.lightKg && m.collision.length).sort((p, q) => long(q) - long(p))[0]!;
      expect(long(strip)).toBeGreaterThan(6);
      h.launch([strip.id], { x: 200 + x, y: 8, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: Math.cos(tilt), y: Math.sin(tilt), z: 0 });
      let was: { x: number; y: number; z: number } | null = null;
      let far = 0;
      let low = Infinity;
      for (let k = 0; k < 180; k++) {
        sw.step(steady(0));
        const p = [...h.light.values()].find((l) => l.members.includes(strip.id))?.piece;
        if (!p) continue;
        if (was) far = Math.max(far, Math.hypot(p.pos.x - was.x, p.pos.z - was.z)); // (in plan: landing, it is laid flat, Spec 04)
        was = { ...p.pos };
        low = Math.min(low, p.pos.y);
      }
      expect(low, `from ${x}, tilted ${tilt}`).toBeLessThan(2); // it flew as a light piece, and came down to the slab
      expect(far, `from ${x}, tilted ${tilt}`).toBeLessThan(0.1);
      sw.dispose();
    }
  }, 60000);
  describe("IMP-32", () => {
    /** A detailed house, and a typed building 200 m east of it as the town's detail zone sets it up. */
    async function beside(type: BlockTypeId) {
      const { BlockColliders } = await import("../../src/sim/blockColliders");
      const sw = new StructureWorld();
      const h = sw.addHouse(exactHouse());
      const b = createBlockBuilding({ ...randomBlockSpec(type, 100_001, createRng(1), 0, 0, 0.4), x: 200, z: 0 });
      const planes = new Map<number, RAPIER.Collider>();
      const made = (c: RAPIER.Collider, plane: number) => {
        sw.townHouseOf.set(c.handle, { x: b.x, z: b.z, index: 1, flat: true });
        sw.townPlaneOf.set(c.handle, plane);
        planes.set(c.handle, c);
      };
      new BlockColliders(sw.world, b, made, (cs) => sw.removeTownColliders(cs), SLAB_DEPTH);
      sw.blocksNear = () => [b];
      sw.step(steady(0));
      return { sw, h, b, planes };
    }
    /** Middles of its ceilings' undersides, the way out of each, and how it is turned. */
    function undersides(b: BlockBuilding, sw: StructureWorld, cols: Iterable<RAPIER.Collider>) {
      const out: { what: string; at: Vec3; down: Vec3; r: RAPIER.Rotation }[] = [];
      for (const c of cols) {
        const plane = sw.townPlaneOf.get(c.handle)!;
        const floor = plane === FLOOR_PLANE;
        if (!floor && plane !== ROOF_PLANE && plane !== ROOF_PLANE + 1) continue;
        const h = c.halfExtents();
        const o = c.translation();
        if (!h || o.y - h.y < 1) continue; // (a mobile home's piers and floor stand on the ground)
        const r = c.rotation();
        // Its own up, in the world.
        const up = { x: 2 * (r.x * r.y - r.w * r.z), y: 1 - 2 * (r.x * r.x + r.z * r.z), z: 2 * (r.y * r.z + r.w * r.x) };
        out.push({ what: `${b.type} ${floor ? "floor" : "roof"} at ${o.y.toFixed(1)} m`, at: { x: o.x - up.x * h.y, y: o.y - up.y * h.y, z: o.z - up.z * h.y }, down: { x: -up.x, y: -up.y, z: -up.z }, r });
      }
      // One of each kind and height is enough.
      return [...new Map(out.map((u) => [u.what, u])).values()];
    }
    const below = (p: Vec3, u: { at: Vec3; down: Vec3 }) => (p.x - u.at.x) * u.down.x + (p.y - u.at.y) * u.down.y + (p.z - u.at.z) * u.down.z;

    test.each(["stripMall", "apartments", "singleWide"] as const)("IMP-32: a loose piece stuck in the underside of a %s's roof or upper floor comes out under it, as a body and as a light piece", async (type) => {
      for (const as of ["body", "light"] as const)
        for (const deep of [0.01, 0.05, 0.1]) {
          const { sw, h, b, planes } = await beside(type);
          const at = undersides(b, sw, planes.values());
          expect(at.length).toBeGreaterThan(0);
          const sheets = h.framing.members.filter((m) => m.kind === "ceiling");
          for (const [i, u] of at.entries()) {
            const id = sheets[i]!.id;
            // A sheet of drywall flat against it, its top `deep` m in, going up at 3 m/s.
            const k0 = deep - sheets[i]!.shapes[0]!.size[1]! / 2;
            const spot = { x: u.at.x - u.down.x * k0, y: u.at.y - u.down.y * k0, z: u.at.z - u.down.z * k0 };
            const piece = () => [...h.light.values()].find((l) => l.members.includes(id))?.piece;
            if (as === "body") {
              const body = h.launch([id], spot, { x: 0, y: 3, z: 0 }, { x: 0, y: 0, z: 0 })!;
              sw.bornAt.set(body.handle, sw.time); // (just torn loose: it stays a body for its first half second)
              body.setRotation(u.r, true);
              const o = h.memberPose(id).pos;
              const t = body.translation();
              body.setTranslation({ x: t.x + spot.x - o.x, y: t.y + spot.y - o.y, z: t.z + spot.z - o.z }, true);
            } else {
              h.launch([id], { x: 100 + i * 5, y: 40, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
              for (let k = 0; k < 90 && !piece(); k++) sw.step(steady(0));
              Object.assign(piece()!, { pos: { ...spot }, vel: { x: 0, y: 3, z: 0 }, q: [u.r.x, u.r.y, u.r.z, u.r.w], clearOfHouse: true });
            }
            expect(below(h.memberPose(id).pos, u)).toBeCloseTo(-k0, 4);
            let high = Infinity;
            let last = -Infinity;
            for (let k = 0; k < 20; k++) {
              sw.step(steady(0));
              last = below(h.memberPose(id).pos, u);
              if (k) high = Math.min(high, last);
            }
            expect(high, `${u.what}, ${deep} m in, as a ${as}`).toBeGreaterThan(-0.02);
            expect(last, `${u.what}, ${deep} m in, as a ${as}`).toBeGreaterThan(0.1); // it falls
          }
          sw.dispose();
        }
    }, 60000);

    test.each(["stripMall", "singleWide"] as const)("IMP-32: a %s's parts that reach the ground push nothing down into it", async (type) => {
      const { sw, planes } = await beside(type);
      let low = 0;
      for (const c of planes.values()) {
        const h = c.halfExtents();
        const o = c.translation();
        if (!h || o.y - h.y > 0) continue;
        low++;
        for (const n of [{ x: 0, y: -1, z: 0 }, { x: 0.6, y: -0.8, z: 0 }, { x: 0, y: 1, z: 0 }]) expect(sw.outward(c, n, { x: o.x, y: 0.02, z: o.z }).y).toBeGreaterThanOrEqual(0);
      }
      expect(low).toBeGreaterThan(0);
      sw.dispose();
    });
  });
  describe("IMP-34", () => {
    const UNDER = IMPACT.slabTop + TWO_STORY.storyHeight - TWO_STORY.floorDepth;
    const TOP = IMPACT.slabTop + TWO_STORY.storyHeight;
    /** A detailed house, and a two-story home 200 m east of it as the town's detail zone sets it up. */
    function beside() {
      const sw = new StructureWorld();
      const h = sw.addHouse(exactHouse());
      const rng = createRng(3);
      const b = createHouse({ ...twoStorySpec({ ...randomHouseSpec(1, rng, 0, 0, 0, "standard"), yaw: 0, hasGarage: true }, rng), x: 200, z: 0 }, rng);
      expect(b.floor).toBeTruthy();
      sw.addTownHouse(1, b);
      sw.townNear = () => [b];
      sw.step(steady(0));
      return { sw, h, b };
    }
    /** Put a sheet of drywall at `at`, turned by `q`, as a body just torn loose or as a light piece; how high it got and how low, over 20 steps. */
    function put(as: "body" | "light", at: (b: Building, thick: number) => Vec3, q: [number, number, number, number], vy: number) {
      const { sw, h, b } = beside();
      const sheet = h.framing.members.find((m) => m.kind === "ceiling")!;
      const id = sheet.id;
      const spot = at(b, sheet.shapes[0]!.size[1]!);
      const piece = () => [...h.light.values()].find((l) => l.members.includes(id))?.piece;
      if (as === "body") {
        const body = h.launch([id], spot, { x: 0, y: vy, z: 0 }, { x: 0, y: 0, z: 0 })!;
        sw.bornAt.set(body.handle, sw.time); // (just torn loose: it stays a body for its first half second)
        body.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }, true);
        const o = h.memberPose(id).pos;
        const t = body.translation();
        body.setTranslation({ x: t.x + spot.x - o.x, y: t.y + spot.y - o.y, z: t.z + spot.z - o.z }, true);
      } else {
        h.launch([id], { x: 100, y: 40, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
        for (let k = 0; k < 90 && !piece(); k++) sw.step(steady(0));
        Object.assign(piece()!, { pos: { ...spot }, vel: { x: 0, y: vy, z: 0 }, q, clearOfHouse: true });
      }
      let high = -Infinity;
      let low = Infinity;
      for (let k = 0; k < 20; k++) {
        sw.step(steady(0));
        const y = h.memberPose(id).pos.y;
        high = Math.max(high, y);
        low = Math.min(low, y);
      }
      const last = h.memberPose(id).pos.y;
      sw.dispose();
      return { high, low, last };
    }
    // In the middle of the floor; up against the end wall, where the pieces that went through were (the sheet is 2.33 m long); and stuck in that wall too.
    const places = [["the middle", () => 0], ["the end wall", (b: Building) => b.width / 2 - 1.27], ["both floor and wall", (b: Building) => b.width / 2 - 1]] as const;
    // Lying flat, or standing on edge (1.1 m high): then its middle is well clear of the floor, as with most that went through.
    const ways = [["flat", [0, 0, 0, 1], 0], ["on edge", [Math.SQRT1_2, 0, 0, Math.SQRT1_2], 0.55]] as [string, [number, number, number, number], number][];

    test.each(["body", "light"] as const)("IMP-34: a loose piece stuck in the underside of a two-story home's upper floor comes out under it, as a %s", (as) => {
      for (const [where, x] of places)
        for (const [way, q, half] of ways)
          for (const deep of [0.01, 0.05, 0.1]) {
            const what = `${way}, at ${where}, ${deep} m in`;
            const r = put(as, (b, t) => ({ x: b.x + x(b), y: UNDER + deep - (half || t / 2), z: 0 }), q, 3);
            expect(r.high, what).toBeLessThan(UNDER + 0.12 - half);
            if (where !== "both floor and wall") expect(r.last, what).toBeLessThan(UNDER - 0.1 - half); // it falls
          }
    }, 60000);

    test.each(["body", "light"] as const)("IMP-34: one stuck in the floor's top comes out on it, as a %s", (as) => {
      for (const [where, x] of places)
        for (const [way, q, half] of ways)
          for (const deep of [0.01, 0.05, 0.1]) {
            const what = `${way}, at ${where}, ${deep} m in`;
            const r = put(as, (b, t) => ({ x: b.x + x(b), y: TOP - deep + (half || t / 2), z: 0 }), q, -3);
            expect(r.low, what).toBeGreaterThan(TOP - 0.12);
            if (where !== "both floor and wall") expect(r.last, what).toBeGreaterThan(TOP - 0.01); // it stays on it
          }
    }, 60000);

    test("IMP-34: the way out of the floor is the side the piece's middle is on, however the contact is turned; from outside the walls it is outward", () => {
      const { sw, b } = beside();
      const floors = sw.townColliders.get(1)!.filter((c) => sw.townHouseOf.get(c.handle)!.floor);
      expect(floors.length).toBeGreaterThan(1); // the floor and its rim
      for (const c of floors)
        for (const x of [0, b.width / 2 - 0.3, b.width / 2 - 0.05])
          for (const n of [{ x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 }, { x: 0.3, y: -0.95, z: 0 }, { x: -0.3, y: -0.95, z: 0 }, { x: 1, y: 0, z: 0 }]) {
            expect(sw.outward(c, n, { x: b.x + x, y: UNDER + 0.05, z: 0 }).y, `under it at ${x}, ${JSON.stringify(n)}`).toBeLessThan(-0.9);
            expect(sw.outward(c, n, { x: b.x + x, y: TOP - 0.05, z: 0 }).y, `on it at ${x}, ${JSON.stringify(n)}`).toBeGreaterThan(0.9);
          }
      const out = sw.outward(floors[0]!, { x: -1, y: 0, z: 0 }, { x: b.x + b.width / 2 + 0.05, y: UNDER + 0.05, z: 0 });
      expect(out.x).toBeCloseTo(1, 6);
      // A piece reaching in under the floor, over a ground wall that is gone, goes down too, not up past the rim.
      expect(sw.outward(floors[0]!, { x: 0, y: 1, z: 0 }, { x: b.x + b.width / 2 + 0.05, y: UNDER - 0.05, z: 0 }).y).toBeLessThan(-0.9);
      sw.dispose();
    });

    test("IMP-34: nothing else of the house pushes a piece down into the ground", () => {
      const { sw, b } = beside();
      let n = 0;
      for (const c of sw.townColliders.get(1)!) {
        if (sw.townHouseOf.get(c.handle)!.floor) continue;
        n++;
        for (const k of [{ x: 0, y: -1, z: 0 }, { x: 0.6, y: -0.8, z: 0 }]) expect(sw.outward(c, k, { x: b.x + b.width / 2 + 0.2, y: 0.02, z: 0 }).y).toBeGreaterThanOrEqual(0);
      }
      expect(n).toBeGreaterThan(4);
      sw.dispose();
    });
  });
  test("STR-38: a light piece more than 15 m outside its group's houses goes to the town's debris field, one in 8 standing for 8; one within 15 m stays", () => {
    const sw = new StructureWorld();
    sw.handOff = true; // (as the town's detail zone sets it)
    const h = sw.addHouse(exactHouse());
    sw.step(steady(0));
    const b = h.building;
    const R = Math.hypot(b.width, b.depth) / 2;
    // 16 light members of one kind, dropped from 30 m well clear of the house (they become
    // light pieces after 0.5 s and are handed off at once), and one dropped 5 m outside it.
    const byKind = new Map<string, number[]>();
    for (const m of h.framing.members) if (m.mass < DETAIL.lightKg && m.mass > 0.5) byKind.set(m.kind, [...(byKind.get(m.kind) ?? []), m.id]);
    const [kind, ids] = [...byKind].find(([, v]) => v.length >= 17)!;
    const far = ids.slice(0, 16);
    far.forEach((id, i) => h.launch([id], { x: b.x + R + 30 + (i % 4) * 3, y: 30, z: b.z + Math.floor(i / 4) * 3 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }));
    const near = ids[16]!;
    h.launch([near], { x: b.x + R + 5, y: 30, z: b.z }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
    for (let k = 0; k < 60 * 4; k++) sw.step(steady(0));
    expect(sw.handed.length).toBe(2);
    for (const o of sw.handed) {
      expect(o.represents).toBe(DETAIL.handOffKeep);
      expect(o.source).toBe(b.id);
      expect(far).toContain(o.member);
      const m = h.framing.members[o.member]!;
      expect(o.def.mass).toBeCloseTo(m.mass, 9);
      expect(o.color).toBe(m.color);
      expect(Math.hypot(o.pos.x - b.x, o.pos.z - b.z)).toBeGreaterThan(R + DETAIL.handOffClearM);
      expect(o.vel.y).toBeLessThan(0); // falling, as it was
      expect(Math.hypot(...o.q)).toBeCloseTo(1, 9);
    }
    expect(kind).toBeTruthy();
    for (const id of far) expect(h.lost[id]).toBe(true);
    expect(h.lostWhy["to the town field"]).toBe(16);
    // The one 5 m outside lands and stays a light piece of the house.
    expect([...h.light.values()].some((l) => l.members.includes(near))).toBe(true);
    expect(h.lost[near]).toBe(false);
    sw.dispose();
    // Outside the town (the structure lab, the wind tunnel) nothing is handed off.
    const lab = new StructureWorld();
    const hl = lab.addHouse(exactHouse());
    lab.step(steady(0));
    hl.launch([far[0]!], { x: b.x + R + 30, y: 30, z: b.z }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
    for (let k = 0; k < 60 * 2; k++) lab.step(steady(0));
    expect(lab.handed.length).toBe(0);
    expect(hl.lost[far[0]!]).toBe(false);
    lab.dispose();
  }, 60000);

  test("STR-45: a sim without a detail engine, as the app's storm, takes no house into detail, and a spot changes nothing", async () => {
    const { createSim } = await import("../../src/sim/loop");
    const run = (spot: boolean) => {
      const sim = createSim({ start: { x: -60, z: 0 }, area: { x: 0, z: 0, radius: 60 }, trees: false }, 1, { vPeak: 90, rMax: 80, tUp: 0 });
      if (spot) sim.setDetailFocus({ x: 0, z: 0 });
      for (let i = 0; i < 240; i++) sim.advance(1 / 60);
      return { detailed: sim.detail.houses.size + sim.world.buildings.filter((b) => b.detail).length, damage: sim.world.buildings.map((b) => [b.rev, b.dod]), pieces: sim.debris.pieces.map((p) => [p.pos.x, p.pos.y, p.pos.z]) };
    };
    const [plain, asked] = [run(false), run(true)];
    expect(asked.detailed).toBe(0);
    expect(asked).toEqual(plain);
    expect(plain.damage.some(([, dod]) => dod! > 0)).toBe(true); // (houses were hit)
  });

  test("STR-39: handed-off pieces join the town's field caught up through the lead, and the run is the same with 1 or 3 detail workers", async () => {
    const { createSim } = await import("../../src/sim/loop");
    const { createLocalBackend } = await import("../../src/sim/detailBackend");
    const { PRESETS } = await import("../../src/config/presets");
    const { defaultParams } = await import("../../src/sim/types");
    // EF4 winds, mature, passing the town centre at 6 s; a 6-house zone 100 m to its right, under
    // its strongest winds from the start. (A 100 m core, not the preset's 300, and only the houses round the zone.)
    const R = 100;
    const ef4 = { ...PRESETS.find((p) => p.id === "ef4-wedge")!.params, rMax: R, tUp: 0, tMature: 600, tRope: 0 };
    const p = { ...defaultParams(), ...ef4 };
    const a = (p.heading * Math.PI) / 180;
    const start = { x: -Math.cos(a) * p.translationSpeed * 6, z: Math.sin(a) * p.translationSpeed * 6 };
    const run = (k: number) => {
      const sim = createSim({ start, detailHouses: 6, area: { x: Math.sin(a) * R, z: Math.cos(a) * R, radius: 90 } }, 1, ef4, (_s, be) => createLocalBackend(be, k));
      sim.setDetailFocus({ x: Math.sin(a) * R, z: Math.cos(a) * R });
      const firstSeen = new Map<number, number>();
      for (let n = 0; n < 60 * 3; n++) {
        sim.advance(1 / 60);
        for (const q of sim.debris.pieces) if (q.represents === DETAIL.handOffKeep && q.kind === "osb" && !firstSeen.has(q.id)) firstSeen.set(q.id, sim.time);
      }
      return { sim, firstSeen };
    };
    const one = run(1);
    const three = run(3);
    const detailed = new Set([...one.sim.detail.houses.keys()].map((i) => one.sim.world.buildings[i]!.id));
    const handed = one.sim.debris.pieces.filter((q) => one.firstSeen.has(q.id));
    expect(handed.length).toBeGreaterThan(30);
    expect(three.sim.detail.houses.size).toBe(6);
    for (const q of handed) {
      expect(detailed.has(q.sourceId)).toBe(true);
      // Born back at its detail step: it joined at least the lead later, already caught up.
      expect(one.firstSeen.get(q.id)! - q.bornAt).toBeGreaterThan(DETAIL.maxLeadS - 0.02);
    }
    const view = (s: typeof one.sim) => s.debris.pieces.map((q) => ({ id: q.id, pos: q.pos, vel: q.vel, represents: q.represents, src: q.sourceId }));
    expect(view(three.sim)).toEqual(view(one.sim));
  }, 600000);

  test("STR-40: the detail zone takes the 12 houses nearest the spot", () => {
    expect(DETAIL.maxHouses).toBe(12);
    const houses = row(400);
    const sel = new ZoneSelector();
    const all = new Set<number>();
    for (let x = -1500; x < 1200; x += 10) for (const i of sel.update(tornado(x), houses, { x: 0, z: 0 }).enter) all.add(i);
    expect(all.size).toBe(12);
    for (const i of all) expect(Math.abs(houses[i]!.x)).toBeLessThanOrEqual(60);
  });

  test("STR-35: a light piece held still by rubble or a wall comes to rest where it lies; it wakes when the wind turns away or its support goes", async () => {
    const RAPIER = (await import("@dimforge/rapier3d-simd-compat")).default;
    const { buildTownColliders } = await import("../../src/sim/townColliders");
    const sw = new StructureWorld();
    const a = exactHouse();
    const h = sw.addHouse(a);
    // Town house B 20 m east (its west wall at x = 13), and a fixed box near A standing in for
    // rubble (top at 0.6 m).
    const b = exactHouse();
    b.x = 20;
    b.id = 1;
    buildTownColliders(sw.world, b, sw.townPlaneOf);
    sw.townNear = () => [b];
    const box = sw.world.createCollider(RAPIER.ColliderDesc.cuboid(0.6, 0.3, 0.6).setTranslation(9, 0.3, 4));
    const shards = h.framing.members.filter((m) => m.kind === "pane");
    sw.step(steady(0));
    // One shard on the ground against B's wall, one on top of the box; 45 mph wind from the
    // west presses the first into the wall.
    h.launch([shards[0]!.id], { x: 12.65, y: 0.3, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    h.launch([shards[1]!.id], { x: 9, y: 1, z: 4 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    const piece = (id: number) => [...h.light.values()].find((l) => l.members.includes(id))?.piece;
    for (let k = 0; k < 60 * 1.5; k++) sw.step(steady(45));
    const wall = piece(shards[0]!.id)!;
    const onBox = piece(shards[1]!.id)!;
    expect(wall.resting).toBe(true);
    expect(onBox.resting).toBe(true);
    expect(onBox.pos.y).toBeGreaterThan(0.6); // still on the box
    // At rest it stays exactly where it lies (no phantom speed, no drift).
    const at = [{ ...wall.pos }, { ...onBox.pos }];
    for (let k = 0; k < 60 * 2; k++) sw.step(steady(45));
    expect(wall.pos).toEqual(at[0]);
    expect(onBox.pos).toEqual(at[1]);
    expect(Math.hypot(wall.vel.x, wall.vel.y, wall.vel.z)).toBe(0);
    // The box goes: the piece on it falls.
    sw.world.removeCollider(box, false);
    for (let k = 0; k < 60; k++) sw.step(steady(45));
    expect(onBox.pos.y).toBeLessThan(at[1]!.y - 0.3);
    // The wind turns to blow from the east, away from the wall: the piece pressed there moves off.
    for (let k = 0; k < 60 * 2; k++) sw.step(steady(45, 180));
    expect(wall.pos.x).toBeLessThan(at[0]!.x - 0.1);
    sw.dispose();
  }, 60000);

  test("STR-42: a light piece pressed against a wall in a storm rests at once, is tried less and less often without a new hit, and falls when the wall goes", async () => {
    const RAPIER = (await import("../../src/sim/rapier")).default;
    const { DETAIL } = await import("../../src/config/structure");
    const sw = new StructureWorld();
    const h = sw.addHouse(exactHouse());
    // A niche in a house's wall, open to the west: back, sides, top and bottom.
    const b = exactHouse();
    Object.assign(b, { x: 30, id: 1 });
    const face = 20;
    const cols = ([[0.1, 1.5, 1.5, 0.1, 0], [-0.8, 1.5, 0.1, 0.8, 1.4], [-0.8, 1.5, 0.1, 0.8, -1.4], [-0.8, 0.1, 1.5, 0.8, 0], [-0.8, 0.1, 1.5, 0.8, 0]] as const).map(([x, hy, hz, hx, z], i) =>
      sw.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(face + x, i === 3 ? 0.4 : i === 4 ? 2.6 : 1.5, z)),
    );
    for (const c of cols) {
      sw.townPlaneOf.set(c.handle, 1);
      sw.townHouseOf.set(c.handle, { index: 1, b } as never);
    }
    sw.townNear = () => [b];
    sw.step(steady(0));
    const shard = h.framing.members.find((m) => m.kind === "roofShingle")!;
    // Blown in there by 120 mph from the west.
    h.launch([shard.id], { x: face - 0.7, y: 1.5, z: 0 }, { x: 10, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
    // (Only there, not at the house it came from.)
    const there = (mph: number) => ({ ...steady(0), at: (p: { x: number; y: number; z: number }) => (p.x > 15 ? steady(mph).at(p) : { x: 0, y: 0, z: 0 }) });
    let rests = 0;
    let presses = 0;
    let was = false;
    const p = () => [...h.light.values()].find((l) => l.members.includes(shard.id))?.piece;
    let from: number | null = null;
    for (let k = 0; k < 60 * 8; k++) {
      sw.step(there(120));
      const q = p();
      if (!q || Math.abs(q.pos.x - face) > 1.5) continue;
      from ??= k;
      presses += +!q.resting;
      if (q.resting && !was) rests++;
      was = q.resting;
    }
    const q = p()!;
    expect(from).not.toBeNull();
    expect(Math.abs(q.pos.x - face)).toBeLessThan(1.5);
    expect(rests).toBeGreaterThan(2);
    // (Before: 30 steps of pressing for each quarter of a second's rest.)
    expect(presses / (60 * 8 - from!)).toBeLessThan(0.35);
    expect(sw.townHits.length).toBe(1);
    // The wall goes: it falls or flies on within a quarter of a second and a bit.
    for (let k = 0; k < 60 && !q.resting; k++) sw.step(there(120));
    const at = { ...q.pos };
    for (const c of cols) sw.world.removeCollider(c, false);
    for (let k = 0; k < 30; k++) sw.step(there(20));
    expect(Math.hypot(q.pos.x - at.x, q.pos.y - at.y, q.pos.z - at.z)).toBeGreaterThan(0.1);
    expect(DETAIL.stuckSteps).toBeLessThan(DETAIL.heldAfterS * 60);
    sw.dispose();
  }, 60000);

  test("STR-42: a light piece whose turning alone is stopped goes on without turning: it doesn't hang in the air", async () => {
    const RAPIER = (await import("../../src/sim/rapier")).default;
    const sw = new StructureWorld();
    const h = sw.addHouse(exactHouse());
    // (Wind only out there, not at the house.)
    const wind: WindSource = { at: (p) => ({ x: p.x > 8 ? 40 : 0, y: 0, z: 0 }), deficit: () => 0 };
    sw.step(wind);
    // A sheet of drywall between two slabs 14 cm apart, 3 m up, the wind along them: room to slide, none to tumble.
    const gap = 0.07;
    for (const s of [-1, 1]) sw.world.createCollider(RAPIER.ColliderDesc.cuboid(2, 0.05, 1).setTranslation(12, 3 + s * (gap + 0.05), 4));
    const sheet = h.framing.members.find((m) => m.kind === "drywall")!;
    h.launch([sheet.id], { x: 12, y: 9, z: 4 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
    const light = () => [...h.light.values()].find((l) => l.members.includes(sheet.id));
    for (let k = 0; k < 10 && !light(); k++) sw.step(wind);
    const piece = light()!.piece;
    Object.assign(piece, { pos: { x: 12, y: 3, z: 4 }, vel: { x: 0, y: 0, z: 0 }, q: [0, 0, 0, 1], resting: false, grounded: false, clearOfHouse: true });
    for (let k = 0; k < 60 * 6; k++) sw.step(wind);
    // (Before: 12.00 for good.)
    expect(piece.pos.x).toBeGreaterThan(12.5);
    sw.dispose();
  }, 60000);

  /** A window pane on the light model, flat on the west wall (x = 13) of a town house 20 m east of the detailed one it came from, 2 m up; and the wind square to that wall
   *  (m/s) whose push times friction just carries it. The wind blows only out there. */
  async function paneOnWall() {
    const sw = new StructureWorld();
    const h = sw.addHouse(exactHouse());
    const b = exactHouse();
    Object.assign(b, { x: 20, id: 1 });
    sw.addTownHouse(1, b);
    sw.townNear = () => [b];
    const wind = { u: 0, w: 0 };
    const source: WindSource = { at: (p) => (p.x > 8 ? { x: wind.u, y: 0, z: wind.w } : { x: 0, y: 0, z: 0 }), deficit: () => 0 };
    sw.step(source);
    const pane = h.framing.members.find((m) => m.kind === "pane")!;
    h.launch([pane.id], { x: 11, y: 9, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
    const light = () => [...h.light.values()].find((l) => l.members.includes(pane.id));
    for (let k = 0; k < 10 && !light(); k++) sw.step(source);
    const p = light()!.piece;
    const s = Math.SQRT1_2;
    const put = (x: number, y: number, q: [number, number, number, number] = [0, 0, s, s]) =>
      Object.assign(p, { pos: { x, y, z: 0 }, vel: { x: 0, y: 0, z: 0 }, q, resting: false, grounded: false, clearOfHouse: true, liftOn: false });
    const carries = Math.sqrt((p.def.mass * GRAVITY) / (IMPACT.friction * 0.5 * AIR_DENSITY * p.def.cda));
    return { sw, h, p, wind, source, put, carries, face: 13 - p.def.dims[2] / 2 - 0.002, run: (secs: number) => { for (let k = 0; k < secs * 60; k++) sw.step(source); } };
  }

  test("STR-44: a light piece only a wall's side holds stays up while the wind's push carries it, and slides down to the ground when the wind drops", async () => {
    const { sw, p, wind, put, carries, face, run } = await paneOnWall();
    // A wind the push of which carries it with a tenth to spare: it comes to rest where it is, and stays.
    wind.u = carries * 1.05;
    put(face, 2);
    run(4);
    expect(p.resting).toBe(true);
    expect(p.pos.y).toBeGreaterThan(1.9);
    // A tenth too little, still from the same side: down it comes, to the wall's foot (the ground, or the rim of the slab, 0.3 m up), and rests.
    wind.u = carries * 0.95;
    run(6);
    expect(p.pos.y - supportHeight(p)).toBeLessThan(0.35);
    expect(p.resting).toBe(true);
    // Pressed there again and left in calm air: the same (before, it hung at 2 m for good).
    wind.u = carries * 1.5;
    put(face, 2);
    run(2);
    expect(p.pos.y).toBeGreaterThan(1.9);
    wind.u = 0;
    run(2);
    expect(p.pos.y - supportHeight(p)).toBeLessThan(0.35);
    sw.dispose();
  }, 60000);

  test("STR-44: in wind too weak to carry it a light piece doesn't come to rest on a wall's side: it slides down without going through anything", async () => {
    const { sw, p, wind, source, put, carries, face } = await paneOnWall();
    // Square to the wall, and at 45° to it, where less of the push is into the wall.
    for (const [share, turn] of [[0.7, 0], [0.9, Math.PI / 4]] as const) {
      Object.assign(wind, { u: carries * share * Math.cos(turn), w: carries * share * Math.sin(turn) });
      put(face, 2);
      let deepest = -Infinity;
      for (let k = 0; k < 60 * 6; k++) {
        sw.step(source);
        if (p.resting) expect(p.pos.y - supportHeight(p)).toBeLessThan(0.35);
        if (Math.abs(p.pos.z) < 3) deepest = Math.max(deepest, p.pos.x);
      }
      // (At 45° the wind may go on pushing it along the wall's foot.)
      expect(p.pos.y - supportHeight(p)).toBeLessThan(0.35);
      expect(deepest).toBeLessThan(13);
    }
    sw.dispose();
  }, 60000);

  test("STR-44: a sheet standing on end that slides down a wall to bare ground never goes into the ground", async () => {
    const RAPIER = (await import("../../src/sim/rapier")).default;
    const sw = new StructureWorld();
    const h = sw.addHouse(exactHouse());
    let u = 0;
    const wind: WindSource = { at: (q) => ({ x: q.x > 8 ? u : 0, y: 0, z: 0 }), deficit: () => 0 };
    sw.step(wind);
    sw.world.createCollider(RAPIER.ColliderDesc.cuboid(0.1, 3, 3).setTranslation(13.1, 3, 0));
    const sheet = h.framing.members.find((m) => m.kind === "drywall")!;
    h.launch([sheet.id], { x: 11, y: 9, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
    const light = () => [...h.light.values()].find((l) => l.members.includes(sheet.id));
    for (let k = 0; k < 10 && !light(); k++) sw.step(wind);
    const p = light()!.piece;
    const [L, , T] = p.def.dims;
    expect(L).toBeGreaterThan(1);
    Object.assign(p, { pos: { x: 13 - T / 2 - 0.002, y: 3, z: 0 }, vel: { x: 0, y: 0, z: 0 }, q: [0, 0, Math.SQRT1_2, Math.SQRT1_2], resting: false, grounded: false, clearOfHouse: true, liftOn: false });
    // Pressed there, then let down slowly by half the push that carries it.
    u = 1.5 * Math.sqrt((p.def.mass * GRAVITY) / (IMPACT.friction * 0.5 * AIR_DENSITY * p.def.cda));
    for (let k = 0; k < 60; k++) sw.step(wind);
    expect(p.resting).toBe(true);
    u /= 1.5 * Math.SQRT2;
    for (let k = 0; k < 60 * 6; k++) {
      sw.step(wind);
      expect(p.pos.y - supportHeight(p)).toBeGreaterThan(-0.01);
    }
    expect(p.pos.y - supportHeight(p)).toBeLessThan(0.05);
    expect(p.resting).toBe(true);
    sw.dispose();
  }, 60000);

  test("STR-44: a light piece lying on something stays there in calm air, and so does one caught in a slot that narrows", async () => {
    const RAPIER = (await import("../../src/sim/rapier")).default;
    const { sw, p, put, run } = await paneOnWall();
    const [L, , T] = p.def.dims;
    // On a box.
    const box = sw.world.createCollider(RAPIER.ColliderDesc.cuboid(0.6, 0.5, 0.6).setTranslation(10, 0.5, 0));
    put(10, 1 + T / 2 + 0.002, [0, 0, 0, 1]);
    run(3);
    expect(p.resting).toBe(true);
    expect(p.pos.y).toBeGreaterThan(1);
    sw.world.removeCollider(box, false);
    // Level in a slot whose walls lean 10° from upright, as wide as the piece is long 2 m up: each a wall by its slope, together they stop it.
    const lean = (10 * Math.PI) / 180;
    for (const side of [-1, 1]) {
      const half = 0.1;
      const x = side * (L / 2 + half / Math.cos(lean));
      const turn = -side * lean;
      sw.world.createCollider(RAPIER.ColliderDesc.cuboid(half, 3, 2).setTranslation(10 + x, 2, 0).setRotation({ x: 0, y: 0, z: Math.sin(turn / 2), w: Math.cos(turn / 2) }));
    }
    put(10, 2.3, [0, 0, 0, 1]);
    run(4);
    expect(p.pos.y).toBeGreaterThan(1.8);
    expect(p.resting).toBe(true);
    sw.dispose();
  }, 60000);

  test("STR-44: a house that left the zone doesn't freeze while the wind alone holds one of its pieces up a wall", async () => {
    const { DetailEngine } = await import("../../src/sim/detailZone");
    const { townState } = await import("../../src/sim/townColliders");
    const a = exactHouse();
    const b = exactHouse();
    Object.assign(b, { x: 20, id: 1 });
    const e = new DetailEngine([a, b]);
    let u = 0;
    Object.assign(e, { wind: { at: (q: Vec3) => ({ x: q.x > 8 ? u : 0, y: 0, z: 0 }), deficit: () => 0 } satisfies WindSource });
    let n = 0;
    const step = (exit: number[] = [], town?: ReturnType<typeof townState>[]) => e.step({ enter: n === 0 ? [{ index: 0, removed: [] }] : [], n: n++, tornado: tornado(-5000, 1), terrain: "open", exit, town });
    step([], [townState(1, b)]);
    const h = e.houses.get(0)!;
    while (!h.complete) step();
    const pane = h.framing.members.find((m) => m.kind === "pane")!;
    h.launch([pane.id], { x: 11, y: 9, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
    const light = () => [...h.light.values()].find((l) => l.members.includes(pane.id));
    for (let k = 0; k < 10 && !light(); k++) step();
    const p = light()!.piece;
    Object.assign(p, { pos: { x: 13 - p.def.dims[2] / 2 - 0.002, y: 2, z: 0 }, vel: { x: 0, y: 0, z: 0 }, q: [0, 0, Math.SQRT1_2, Math.SQRT1_2], resting: false, grounded: false, clearOfHouse: true, liftOn: false });
    u = 1.5 * Math.sqrt((p.def.mass * GRAVITY) / (IMPACT.friction * 0.5 * AIR_DENSITY * p.def.cda));
    step([0]);
    h.releasedAt = -DETAIL.settleTimeout - 1;
    for (let k = 0; k < 60 * 5; k++) step();
    expect(p.resting).toBe(true);
    expect(p.pos.y).toBeGreaterThan(1.9);
    expect(h.frozen).toBe(false);
    // The wind drops: down it comes, and only then the house freezes.
    u = 0;
    for (let k = 0; k < 60 * 5 && !h.frozen; k++) step();
    expect(h.frozen).toBe(true);
    expect(h.memberPose(pane.id).pos.y).toBeLessThan(1);
    e.dispose();
  }, 60000);
});
