/** Bodies drawn between the sim's states (Spec 06 v1.45, REND-40). */
import * as THREE from "three";
import { describe, expect, test, vi } from "vitest";
import { DISPLAY, TRACK_DRAW } from "../../src/config/render";
import { createRng } from "../../src/core/math/rng";
import type { Building } from "../../src/core/damage/types";
import type { Piece } from "../../src/core/debris/piece";
import { qrot } from "../../src/core/structure/framing";
import type { Vec3 } from "../../src/core/math/vec";
import { createPoleView, createTreeView, createVehicleView } from "../../src/render/bodyView";
import type { BodyView } from "../../src/render/bodyView";
import { IMPACT } from "../../src/config/impacts";
import { createClearWay } from "../../src/render/clearWay";
import { createAloftLayer, createDebrisLayer, debrisInstance } from "../../src/render/debris";
import { createDisplaySmoother } from "../../src/render/displaySmoother";
import { createPieceView } from "../../src/render/pieceView";
import { createPoleLayer } from "../../src/render/poles";
import { createTreeLayer } from "../../src/render/trees";
import { peakTexels, TrackLayer, trackTexels } from "../../src/render/groundTrackLayer";
import type { GroundTrack, TrackTile } from "../../src/sim/groundTrack";
import { createSmoothScreen } from "../../src/render/smoothScreen";
import { TracerField } from "../../src/render/tracers";
import { rowSender } from "../../src/render/uploads";
import { createVehicleLayer } from "../../src/render/vehicles";
import { createSim } from "../../src/sim/loop";
import { PassThroughMonitor } from "../../src/sim/passThrough";
import type { Tracked } from "../../src/sim/passThrough";
import { PoleStand } from "../../src/sim/poles";
import { initRapier } from "../../src/sim/structureWorld";
import { TreeStand } from "../../src/sim/trees";
import { VehicleYard } from "../../src/sim/vehicles";
import { Card } from "../card";
import { sharedTown } from "../towns";
import { QUICK_PASS } from "../harness/runPassthrough";
import { baseState } from "../helpers";
import { exactHouse } from "../houseHelpers";

let ids = 0;
const piece = (at: [number, number, number], dims: [number, number, number] = [0.4, 0.3, 0.02], o: object = {}): Piece =>
  ({ id: ids++, kind: "shingle", def: { label: "test", dims }, pos: { x: at[0], y: at[1], z: at[2] }, q: [0, 0, 0, 1], resting: false, color: 1, represents: 1, sourceId: 0, ...o }) as unknown as Piece;
const put = (p: Piece, x: number, y: number, z: number) => Object.assign(p.pos, { x, y, z });
const view = (houses: Building[] = []) => {
  const way = createClearWay();
  const pieces = createPieceView(way);
  return {
    state(list: Piece[], t: number) {
      way.note(houses, [], t);
      pieces.state(list, t);
    },
    at: (t: number, i = 0): Vec3 => ({ ...pieces.show(t)[i]!.pos }),
    show: (t: number) => pieces.show(t),
  };
};
/** The points of a piece's box that are watched: its middle and its corners. */
const points = (p: { pos: Vec3; q: Piece["q"]; def: Piece["def"] }): Vec3[] => {
  const [L, W, T] = p.def.dims;
  const out = [{ ...p.pos }];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
    const c = qrot(p.q, { x: (x * L) / 2, y: (y * T) / 2, z: (z * W) / 2 });
    out.push({ x: p.pos.x + c.x, y: p.pos.y + c.y, z: p.pos.z + c.z });
  }
  return out;
};

describe("Spec 06 v1.45 — bodies drawn between the sim's states", () => {
  test("REND-40: with states 11–165 ms apart, a piece in flight moves at every draw, by 0.6–1.4 of its speed, turning the shorter way", () => {
    const tornado = baseState();
    for (const speed of [1, 4]) {
      const rng = createRng(3 + speed);
      const sm = createDisplaySmoother();
      const v = view();
      const p = piece([0, 40, 0]);
      const place = (t: number) => {
        put(p, 50 * t, 40 + 5 * t, 0);
        const a = 3 * t; // rad: 0.5 a state at the most, and past a half turn
        p.q = [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
      };
      let [t, lastPost, nextPost] = [1, 0, 0];
      const snap = () => ({ tornado, time: t });
      let f = snap();
      let last: { x: number; now: number; turn: number } | null = null;
      let draws = 0;
      const step = { lo: Infinity, hi: 0, turn: 0 };
      for (let now = 0; now < 8; now += 1 / 120) {
        if (now >= nextPost) {
          t += (now - lastPost) * speed * (0.8 + 0.4 * rng());
          lastPost = now;
          f = snap();
          place(t);
          v.state([p], t);
          const r = rng();
          nextPost = now + (r < 0.1 ? 0.11 + 0.055 * rng() : r < 0.2 ? 0.011 : 0.02 + 0.04 * rng());
        }
        const shown = sm.show(f, f, 1, now);
        const d = v.show(shown.time)[0]!;
        const at = { x: d.pos.x, now, turn: 2 * Math.atan2(d.q[1], d.q[3]) };
        expect(Math.hypot(...d.q)).toBeCloseTo(1, 9);
        if (now > 2 && last) {
          draws++;
          const ratio = (at.x - last.x) / (50 * speed * (now - last.now));
          step.lo = Math.min(step.lo, ratio);
          step.hi = Math.max(step.hi, ratio);
          let turned = Math.abs(at.turn - last.turn) % (2 * Math.PI);
          if (turned > Math.PI) turned = 2 * Math.PI - turned;
          step.turn = Math.max(step.turn, turned / (3 * speed * (now - last.now)));
          expect(d.pos.y).toBeCloseTo(40 + d.pos.x / 10, 9);
        }
        last = at;
      }
      expect(draws).toBeGreaterThan(600);
      expect(step.lo).toBeGreaterThan(0.6);
      expect(step.hi).toBeLessThan(1.4);
      expect(step.turn).toBeLessThan(1.5);
    }
  });

  test("REND-40: a new piece is drawn at once where it appeared and catches up without going back; one that is gone is gone; a reset or a jump shows the new state", () => {
    const v = view();
    const [a, b] = [piece([0, 30, 0]), piece([5, 30, 0])];
    const at = (t: number, list: Piece[]) => {
      put(a, 20 * t, 30, 0);
      v.state(list, t);
    };
    for (let k = 0; k <= 10; k++) at(k * 0.05, [a]);
    // The drawn moment is 0.1 s behind the newest state.
    expect(v.at(0.4).x).toBeCloseTo(8, 9);
    // Torn off at 0.55 s, at 20 m/s.
    const torn = (t: number) => put(b, 5 + 20 * (t - 0.55), 30, 0);
    torn(0.55);
    at(0.55, [a, b]);
    expect(v.show(0.45).map((p) => p.pos.x)).toEqual([expect.closeTo(9, 9), 5]);
    let last = 5;
    let caught = Infinity;
    let state = 0.55;
    for (let t = 0.455; t < 1; t += 0.005) {
      if (t + 0.1 > state + 0.05) {
        state += 0.05;
        torn(state);
        at(state, [a, b]);
      }
      const x = v.show(t)[1]!.pos.x;
      expect(x).toBeGreaterThanOrEqual(last - 1e-9);
      expect(x - last).toBeLessThan(20 * 0.005 * 1.01);
      if (Math.abs(x - (5 + 20 * (t - 0.55))) < 1e-6) caught = Math.min(caught, t);
      last = x;
    }
    // (0.1 s ahead of the drawn moment: it waits for the next state, then goes at half speed until the moment is there.)
    expect(caught).toBeGreaterThan(0.56);
    expect(caught).toBeLessThan(0.65);
    // Settled, broken or taken over: whoever draws it now does so from this state on.
    at(1.1, [b]);
    expect(v.show(1).length).toBe(1);
    // Another run, whose pieces have the same numbers.
    const c = piece([500, 3, 0], undefined, { id: b.id });
    v.state([c], 0);
    expect(v.at(0)).toEqual({ x: 500, y: 3, z: 0 });
    // A long jump ahead, and one no piece makes by itself.
    put(c, 700, 3, 0);
    v.state([c], 5);
    expect(v.at(5).x).toBe(700);
    put(c, 730, 3, 0);
    v.state([c], 5.1);
    expect([v.at(5.02).x, v.at(5.08).x]).toEqual([700, 730]);
    // Paused (the same time again): its latest state.
    put(c, 731, 3, 0);
    v.state([c], 5.1);
    expect(v.at(5.1).x).toBe(731);
  });

  test("REND-46: in a list whose pieces join, leave, come back and change places, each is drawn exactly as it would be with no others there", () => {
    const rng = createRng(46);
    const house: Building = { ...exactHouse(), id: 1, x: 0, z: 0, yaw: 0 };
    type Mover = { p: Piece; v: [number, number, number]; in: boolean; own: ReturnType<typeof view> };
    const all: Mover[] = Array.from({ length: 150 }, () => ({
      p: piece([60 * rng() - 30, 12 * rng(), 60 * rng() - 30], [3 * rng() + 0.1, 1.5 * rng() + 0.1, 0.1]),
      v: [60 * rng() - 30, 6 * rng() - 3, rng() < 0.2 ? 0 : 60 * rng() - 30],
      in: rng() < 0.7,
      own: view([house]),
    }));
    const crowd = view([house]);
    let order = all.filter((m) => m.in);
    let [met, came, back] = [0, 0, 0];
    const gone = new Set<Mover>();
    for (let n = 1; n <= 60; n++) {
      const t = n * 0.05;
      for (const m of all) {
        // (Some stand still for a while.)
        if ((n + m.p.id) % 20 < 6) continue;
        put(m.p, m.p.pos.x + 0.05 * m.v[0], Math.abs(m.p.pos.y + 0.05 * m.v[1]), m.p.pos.z + 0.05 * m.v[2]);
        const a = 2 * t + m.p.id;
        m.p.q = [Math.sin(a / 2) * 0.6, Math.sin(a / 2) * 0.8, 0, Math.cos(a / 2)];
      }
      for (const m of all) {
        if (m.in && rng() < 0.04) {
          m.in = false;
          gone.add(m);
          // (Alone again from its next state on, as one that is new.)
          m.own = view([house]);
          order = order.filter((o) => o !== m);
        } else if (!m.in && rng() < 0.1) {
          m.in = true;
          came++;
          if (gone.has(m)) back++;
          order.splice(Math.floor(rng() * (order.length + 1)), 0, m);
        }
      }
      if (n % 9 === 0) for (let k = 0; k < 20; k++) {
        const [i, j] = [Math.floor(rng() * order.length), Math.floor(rng() * order.length)];
        [order[i], order[j]] = [order[j]!, order[i]!];
      }
      if (n % 25 === 0) order.reverse();
      crowd.state(order.map((m) => m.p), t);
      for (const m of order) m.own.state([m.p], t);
      for (const s of [-0.09, -0.075, -0.06]) {
        const drawn = crowd.show(t + s);
        expect(drawn.length).toBe(order.length);
        order.forEach((m, i) => {
          const [d, e] = [drawn[i]!, m.own.show(t + s)[0]!];
          if (d.id !== m.p.id || d.pos.x !== e.pos.x || d.pos.y !== e.pos.y || d.pos.z !== e.pos.z || d.q.some((v, k) => v !== e.q[k])) throw new Error(`state ${n}: piece ${m.p.id} is drawn elsewhere than alone`);
          met++;
        });
      }
    }
    expect(met).toBeGreaterThan(10_000);
    expect(came).toBeGreaterThan(100);
    expect(back).toBeGreaterThan(50);
  });

  test("REND-46: the instances written are to the last digit what composing them one by one gives, also enlarged, lying and recolored", () => {
    const rng = createRng(47);
    const kinds = ["shingle", "stud", "wallPanel", "roofSection", "treeTop", "mobileHome"];
    const list = Array.from({ length: 80 }, (_, i) => {
      const q = [rng() - 0.5, rng() - 0.5, rng() - 0.5, rng() - 0.5] as Piece["q"];
      const f = 1 / Math.hypot(...q);
      return piece([900 * rng(), 50 * rng(), 900 * rng()], [3 * rng() + 0.1, rng() + 0.1, 0.1 * rng() + 0.01], { kind: kinds[i % kinds.length], color: Math.floor(0xffffff * rng()), resting: rng() < 0.3, q: q.map((v) => v * f) });
    });
    const layer = createDebrisLayer(100);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    for (const enlarge of [1, 3, 1]) {
      list[7]!.color ^= 0xff;
      list[8]!.resting = !list[8]!.resting;
      layer.sync(list, enlarge);
      const own = list.filter((p) => p.kind !== "treeTop" && (p.kind as string) !== "mobileHome");
      expect(layer.mesh.count).toBe(own.length);
      own.forEach((p, i) => {
        const d = debrisInstance(p, enlarge);
        m.compose(new THREE.Vector3(...d.position), new THREE.Quaternion(...d.quaternion), new THREE.Vector3(...d.scale));
        expect(Array.from(layer.mesh.instanceMatrix.array.slice(16 * i, 16 * i + 16))).toEqual(m.elements.map(Math.fround));
        expect(Array.from(layer.mesh.instanceColor!.array.slice(3 * i, 3 * i + 3))).toEqual(c.setHex(d.color).toArray().map(Math.fround));
      });
    }
  });

  test("REND-40: no piece is drawn on a way through a standing wall, roof or slab: round a corner, onto the slab and past an open wall", () => {
    const house = { ...exactHouse(), id: 1, x: 0, z: 0, yaw: 0 }; // 14 × 11 m, walls 3 m, on a 0.3 m slab
    const run = (from: [number, number, number], to: [number, number, number], dims?: [number, number, number], b: Building = house) => {
      const v = view([b]);
      const p = piece(from, dims);
      v.state([p], 1);
      put(p, ...to);
      v.state([p], 1.1);
      return [0.02, 0.04, 0.06, 0.08].map((s) => v.at(1 + s).x);
    };
    const [x0, x1] = [9, 5];
    const [near, far] = [[x0, x0, x1, x1], [0.02, 0.04, 0.06, 0.08].map((s) => x0 + (x1 - x0) * 10 * s)];
    const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 9));
    // From beside the end wall to behind the back wall: the straight way cuts the corner.
    close(run([x0, 1.5, 3], [x1, 1.5, 7]), near);
    close(run([x0, 1.5, 7], [x1, 1.5, 9]), far);
    // Its middle clear of the corner, its box not.
    close(run([x0, 1.5, 4.5], [x1, 1.5, 7.5]), far);
    close(run([x0, 1.5, 4.5], [x1, 1.5, 7.5], [4, 2, 0.1]), near);
    // Over the ridge from slope to slope is clear, through it isn't.
    close(run([x0, 9, 0], [x1, 9, 0]), far);
    close(run([4, 4.2, -4.6], [4, 4.2, 4.6]).map((_, i) => near[i]!), near);
    // Low past the slab's corner, the house gone; and above it.
    const swept = { ...house, sweep: { ...house.sweep, failed: {} as never } };
    close(run([x0, 0.1, 4], [x1, 0.1, 7], undefined, swept), near);
    close(run([x0, 1, 4], [x1, 1, 7], undefined, swept), far);
    // Through a wall that is down in the newest state.
    const open = { ...house, panels: house.panels.map((p) => ({ ...p, failed: {} as never })) };
    close(run([x0, 1.5, 0], [x1, 1.5, 0], undefined, open), far);
    close(run([x0, 1.5, 0], [x1, 1.5, 0]), near);
  });

  test("REND-40: beside a house that slides off its slab a piece is drawn at the newest state, as the house is; then it goes on from there", () => {
    const house: Building = { ...exactHouse(), id: 1, x: 0, z: 0, yaw: 0 };
    const v = view([house]);
    // Pushed along by its end wall at 5 m/s; another far off.
    const [p, q] = [piece([7.3, 1, 0]), piece([60, 1, 0])];
    let t = 1;
    const state = (sliding: boolean) => {
      t += 0.05;
      if (sliding) {
        house.shift = { x: (house.shift?.x ?? 0) + 0.25, z: 0 };
        p.pos.x += 0.25;
      }
      q.pos.x += 1;
      v.state([p, q], t);
    };
    state(false);
    let last = 0;
    for (let k = 0; k < 40; k++) {
      state(k < 20);
      for (const lag of [0.1, 0.08, 0.06]) {
        const [a, b] = v.show(t - lag).map((s) => s.pos.x);
        // Never in the wall, never back.
        expect(a!).toBeGreaterThan(7 + (house.shift?.x ?? 0) + 0.29);
        expect(a!).toBeGreaterThanOrEqual(last);
        last = a!;
        if (k > 2) expect(b!).toBeLessThan(q.pos.x - 1);
      }
    }
    expect(last).toBeCloseTo(p.pos.x, 9);
  });

  test("REND-40: among many sliding houses, each body beside one is found: small ones by their place, large ones, and those beside a house that has gone far", () => {
    const rng = createRng(5);
    const houses = Array.from({ length: 120 }, (_, i): Building => ({ ...exactHouse(), id: i, x: 30 * (i % 12) - 180, z: 30 * Math.floor(i / 12) - 150, yaw: rng() }));
    const way = createClearWay();
    way.note(houses, [], 1);
    const went = houses.map((h, i) => {
      if (i % 3) return null;
      const far = i % 2 ? 60 : 4;
      return (h.shift = { x: far * Math.sin(i), z: far * Math.cos(i) });
    });
    way.note(houses, [], 2);
    const P = new Float64Array(7);
    let found = 0;
    for (let k = 0; k < 4000; k++) {
      [P[0], P[1], P[2]] = [500 * (rng() - 0.5), 8 * rng(), 500 * (rng() - 0.5)];
      const r = k % 5 ? 3 * rng() : 5 + 12 * rng();
      const is = houses.some((h, i) => {
        const w = went[i];
        const R = Math.hypot(h.width, h.depth) / 2 + IMPACT.slabMargin + r + (w ? Math.hypot(w.x, w.z) : 0) + 1;
        return w && P[1]! - r <= IMPACT.slabTop + h.wallHeight + h.roofRise && Math.hypot(P[0]! - h.x - w.x, P[2]! - h.z - w.z) < R;
      });
      expect(way.beside(r, P, 0, 1.5)).toBe(is);
      found += +is;
      expect(way.beside(r, P, 0, 2)).toBe(false);
    }
    expect(found).toBeGreaterThan(400);
    expect(found).toBeLessThan(3600);
  });

  test("REND-40, IMP-01: over a tornado's pass, no piece is drawn on its way through a wall, roof or slab, nor its corners farther into one than the sim has them; those in flight move at every draw", async () => {
    await initRapier();
    const sim = createSim({ area: { x: 0, z: 0, radius: 220 } }, 3, QUICK_PASS);
    (sim.debris as { cap: number }).cap = 1000;
    const { buildings, blocks } = sim.world;
    const way = createClearWay();
    // With the rule and without it: what it is there for must happen in this run.
    const looks = [true, false].map((careful) => ({
      careful,
      pieces: createPieceView(careful ? way : { ...way, clear: () => true, stirred: () => false }),
      drawn: new PassThroughMonitor(buildings),
      last: new Map<number, Vec3>(),
      between: 0,
    }));
    const own = new PassThroughMonitor(buildings);
    /** Each piece's last states. */
    const states = new Map<Piece, { t: number; at: Vec3[] }[]>();
    const rng = createRng(11);
    const sm = createDisplaySmoother();
    const [free, roof] = [{ n: 0, moved: 0 }, { n: 0, moved: 0 }];
    let [now, nextPost] = [0, 0];
    let f = sim.advance(1 / 60);
    while (sim.time < 5) {
      if (now >= nextPost) {
        // A state 1 to 10 steps on.
        const n = rng() < 0.1 ? 8 + Math.floor(3 * rng()) : 1 + Math.floor(4 * rng());
        for (let k = 0; k < n; k++) f = sim.advance(1 / 60);
        nextPost = now + n / 60;
        const t = f.curr.time;
        for (const p of sim.debris.pieces) {
          const l = states.get(p) ?? states.set(p, []).get(p)!;
          l.push({ t, at: points(p) });
          if (l.length > 16) l.shift();
        }
        way.note(buildings, blocks, t);
        for (const l of looks) l.pieces.state(sim.debris.pieces, t);
      }
      const t = sm.show(f.curr, f.curr, 1, now).time;
      for (const l of looks) {
        const [from, to, ends]: Tracked[][] = [[], [], []];
        l.pieces.show(t).forEach((d, i) => {
          const p = sim.debris.pieces[i]!;
          const S = states.get(p)!;
          const b = l.last.get(p.id);
          l.last.set(p.id, { ...d.pos });
          const [y, z] = [S[S.length - 1]!, S[S.length - 2]];
          // In flight: over 5 m/s, and in the air clear of every house or on one's roof.
          if (l.careful && b && z && S.length > 8 && d.pos.y > 1.5 && Math.hypot(y.at[0]!.x - z.at[0]!.x, y.at[0]!.z - z.at[0]!.z) > 5 * (y.t - z.t)) {
            const c = buildings.some((h) => Math.hypot(h.x - d.pos.x, h.z - d.pos.z) < Math.hypot(h.width, h.depth) / 2 + 2) ? roof : free;
            c.n++;
            if (Math.hypot(d.pos.x - b.x, d.pos.y - b.y, d.pos.z - b.z) > 1e-6) c.moved++;
          }
          // Between which two states it is, if it isn't at one.
          for (let k = S.length - 1; k > 0; k--) {
            const [A, B] = [S[k - 1]!, S[k]!];
            const [ax, bx, az, bz] = [A.at[0]!.x, B.at[0]!.x, A.at[0]!.z, B.at[0]!.z];
            const len = Math.hypot(bx - ax, bz - az);
            if (len < DISPLAY.still) continue;
            const u = ((d.pos.x - ax) * (bx - ax) + (d.pos.z - az) * (bz - az)) / len ** 2;
            if (u < 1e-6 || u > 1 - 1e-6 || Math.hypot(d.pos.x - ax - u * (bx - ax), d.pos.z - az - u * (bz - az)) > 1e-6) continue;
            l.between++;
            const as = (at: Vec3[]): Tracked[] => at.map((pos, c) => ({ key: `${p.id} ${t} ${c}`, source: c ? "corner" : "middle", label: p.def.label, pos }));
            from!.push(...as(A.at));
            to!.push(...as(points(d)));
            ends!.push(...as(B.at));
            break;
          }
        });
        l.drawn.observe(t, from!);
        l.drawn.observe(f.curr.time, to!);
        if (!l.careful) continue;
        own.observe(t, from!);
        own.observe(f.curr.time, ends!);
      }
      now += 1 / 60;
    }
    // (A corner the sim itself has in a wall at the next state crosses it once; one cut on the way there twice, in and out.)
    const mine = new Map<string, number>();
    for (const v of own.violations) if (v.source === "corner") mine.set(v.key, (mine.get(v.key) ?? 0) + 1);
    const [good, naive] = looks.map((l) => l.drawn.violations.filter((v) => mine.get(v.key) !== 1));
    expect(free.n).toBeGreaterThan(300);
    expect(free.moved).toBe(free.n);
    // (One that turns as it slides down a roof is drawn at the states.)
    expect(roof.moved / roof.n).toBeGreaterThan(0.8);
    expect(naive!.filter((v) => /wall|roof/.test(v.kind)).length).toBeGreaterThan(50);
    expect(good!.slice(0, 3).map((v) => `${v.source} of a ${v.label} ${v.kind} (${v.detail}) at ${JSON.stringify(v.at)}`)).toEqual([]);
  }, 60000);

  test("REND-40: bodies that began to move are found among what changed, also when their layer took the changes first, or took some of them", () => {
    const { trees, vehicles } = sharedTown("mixed");
    const upright = [0, 0, 0, 1] as const;
    const cases = [
      () => {
        const s = new TreeStand(trees!.specs);
        return { s, v: createTreeView(createClearWay()) as BodyView<never>, move: (i: number, k: number) => s.moveBody(i, { x: k, y: 1, z: 0 }, upright) };
      },
      () => {
        const s = new VehicleYard(vehicles!.specs);
        return { s, v: createVehicleView(createClearWay()) as BodyView<never>, move: (i: number, k: number) => s.move(i, [k, 1, 0], upright, true) };
      },
    ];
    for (const make of cases) {
      const { s, v, move } = make();
      let t = 0;
      const state = () => (v.state(s as never, (t += 0.05)), [...v.moving].sort((a, b) => a - b));
      expect(state()).toEqual([]);
      // As in the app: its view first, then the layer takes them.
      move(3, 1);
      expect(state()).toEqual([3]);
      s.takeViewChanges();
      move(4, 1);
      expect(state()).toEqual([3, 4]);
      // Taken before its view looked: all of them, or the first of two.
      move(5, 1);
      s.takeViewChanges();
      expect(state()).toEqual([3, 4, 5]);
      move(6, 1);
      s.takeViewChanges();
      move(7, 1);
      expect(state()).toEqual([3, 4, 5, 6, 7]);
      // Nothing new, and then one of them on.
      expect(state()).toEqual([3, 4, 5, 6, 7]);
      move(5, 2);
      expect([...(s.changedSince(s.version - 1) ?? [])]).toContain(5);
    }
  });

  test("REND-40: vehicles, trees and poles moving as bodies are drawn between the states too, each layer as if drawn afresh; one that has stopped, was cut short by a jump or stands in another town is drawn where the sim has it", () => {
    const town = sharedTown("mixed");
    const matrices = (g: THREE.Object3D): string[] => {
      const out: string[] = [];
      g.traverse((o) => {
        const m = o as THREE.InstancedMesh;
        if (m.isInstancedMesh) for (let i = 0; i < m.count; i++) out.push(Array.from(m.instanceMatrix.array.slice(16 * i, 16 * i + 16), (v) => v.toFixed(3)).join());
        else if (m.geometry?.attributes.a) out.push(...["a", "b"].map((k) => Array.from(m.geometry.attributes[k]!.array, (v) => v.toFixed(3)).join()));
      });
      return out.sort();
    };
    /** `move(k)`: the k-th state's change; `x`: where thing 7 is in the sim's newest state. */
    const run = <S extends { version: number }>(make: () => S, view: BodyView<S>, layer: () => { group: THREE.Object3D; draw(s: S, t: number, b: BodyView<S> | null): void }, move: (s: S, k: number) => void, x: (s: S) => number) => {
      let stand = make();
      const drawn = layer();
      const card = new Card();
      let t = 100;
      view.state(stand, t);
      const draw = (lag: number): number | null => {
        view.show(t - lag);
        drawn.draw(stand, t - lag, view);
        card.draw(drawn.group);
        expect(card.stale(drawn.group)).toBe(0);
        return view.at(7)?.[0] ?? null;
      };
      /** What it shows is what a layer made now would show: of the bodies between their states, or of the sim's state alone. */
      const fresh = (lag: number, between = true) => {
        const l = layer();
        l.draw(stand, t - lag, between ? view : null);
        expect(matrices(drawn.group)).toEqual(matrices(l.group));
      };
      const step = (k: number | null, dt = 0.05) => {
        t += dt;
        if (k !== null) move(stand, k);
        view.state(stand, t);
      };
      draw(0);
      expect(view.moving.size).toBe(0);
      // Moving 0.5 m a state, drawn five times each: at every draw a fifth of that on.
      const at: number[] = [];
      for (let k = 1; k <= 14; k++) {
        step(k);
        for (let d = 0; d < 5; d++) at.push(draw(0.1 - 0.01 * d)!);
      }
      for (let i = at.length - 40; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeCloseTo(0.1, 6);
      fresh(0.06);
      // It has stopped: drawn where the sim has it, and from then on no more until it moves again.
      for (let k = 0; k < 5; k++) step(null), draw(0.1);
      expect(view.moving.size).toBe(0);
      fresh(0.1, false);
      // On again, and in the middle of it a long jump ahead without another change.
      for (let k = 15; k <= 18; k++) step(k);
      expect(draw(0.1)).toBeLessThan(x(stand) - 0.5);
      step(null, 3);
      draw(0);
      fresh(0, false);
      step(null);
      draw(0);
      expect(view.moving.size).toBe(0);
      // Moving, and then another run's.
      for (let k = 19; k <= 22; k++) step(k), draw(0.1);
      stand = make();
      t = 0;
      view.state(stand, t);
      expect(draw(0)).toBeNull();
      fresh(0, false);
    };
    const way = createClearWay();
    way.note([], [], 0);
    const colors = false;

    const car = town.vehicles!.specs[7]!;
    const camera = { x: car.x, y: 5, z: car.z };
    run(
      () => new VehicleYard(town.vehicles!.specs),
      createVehicleView(way),
      () => {
        const l = createVehicleLayer();
        return { group: l.group, draw: (s, _t, b) => l.sync(s, camera, colors, b) };
      },
      (s, k) => s.move(7, [car.x + 0.5 * k, 1, car.z], [0, 0, 0, 1], true),
      (s) => s.states[7]!.pos[0],
    );
    const tree = town.trees!.specs[7]!;
    run(
      () => {
        const s = new TreeStand(town.trees!.specs);
        Object.assign(s.states[7]!, { mode: "snapped", dod: 4, snapZ: 3, failTime: 1, crownLeft: 0.5, body: [tree.x, 3, tree.z, 0, 0, 0, 1] });
        return s;
      },
      createTreeView(way),
      () => {
        const l = createTreeLayer();
        return { group: l.group, draw: (s, t, b) => l.sync(s, t, colors, b) };
      },
      (s, k) => s.moveBody(7, { x: tree.x + 0.5 * k, y: 3, z: tree.z }, [0, 0, 0, 1]),
      (s) => s.states[7]!.body![0],
    );
    // A broken pole, with the wires that hang from its neighbors.
    const pole = town.poles!.specs[7]!;
    run(
      () => {
        const s = new PoleStand(town.poles!.specs);
        Object.assign(s.states[7]!, { dod: 4, brokenAt: 1, leanDir: 1 });
        s.spans[7] = 1;
        s.moveBody(7, { x: pole.x, y: 0.2, z: pole.z }, [0, 0, 0, 1]);
        return s;
      },
      createPoleView(way),
      () => {
        const l = createPoleLayer();
        return { group: l.group, draw: (s, t, b) => l.sync(s, t, colors, 1080, b) };
      },
      (s, k) => s.moveBody(7, { x: pole.x + 0.5 * k, y: 0.2, z: pole.z }, [0, 0, 0, 1]),
      (s) => s.states[7]!.pos[0],
    );
  });

  test("REND-40: a vehicle's or a tree's straight way through a house is not drawn", () => {
    const house: Building = { ...exactHouse(), id: 1, x: 0, z: 0, yaw: 0 };
    const way = createClearWay();
    const spec = (o: object) => ({ kind: "sedan", id: 0, x: 0, z: 0, y: 0, yaw: 0, color: 0, ...o }) as never;
    const yard = new VehicleYard([spec({ x: 0, z: 9 })]);
    const cars = createVehicleView(way);
    const go = (x: number, z: number, t: number) => {
      yard.move(0, [x, 0.8, z], [0, 0, 0, 1], true);
      way.note([house], [], t);
      cars.state(yard, t);
    };
    way.note([house], [], 1);
    cars.state(yard, 1);
    // Along the back wall, and then round the corner in one state.
    go(4, 8, 1.1);
    go(8, 8, 1.2);
    cars.show(1.15);
    expect(cars.at(0)![0]).toBeCloseTo(6, 6);
    go(12, 3, 1.3);
    const xs = [1.21, 1.24, 1.26, 1.29].map((t) => (cars.show(t), cars.at(0)![0]));
    expect(xs).toEqual([8, 8, 12, 12].map((v) => expect.closeTo(v, 6)));

    const stand = new TreeStand([{ ...sharedTown("mixed").trees!.specs[0]!, x: 0, z: 12, height: 12 }]);
    Object.assign(stand.states[0]!, { mode: "uprooted", dod: 3, body: [-6, 1, 9, 0, 0, 0, 1] });
    const trees = createTreeView(way);
    trees.state(stand, 1.3);
    const lie = (x: number, z: number, t: number) => {
      stand.moveBody(0, { x, y: 1, z }, [0, 0, 0, 1]);
      way.note([house], [], t);
      trees.state(stand, t);
      return [t - 0.07, t - 0.03].map((k) => (trees.show(k), (trees.at(0) ?? stand.states[0]!.body!)[2]));
    };
    // Its foot at the pose, its stem along x: behind the house; then to the front of it, its foot clear of the end wall but its stem not.
    lie(-9, 9, 1.4);
    const [a, b] = lie(-9, 8, 1.5);
    expect(a!).toBeCloseTo(8.7, 6);
    expect(b!).toBeCloseTo(8.3, 6);
    expect(lie(-9, -8, 1.6)).toEqual([expect.closeTo(8, 6), expect.closeTo(-8, 6)]);
  });

  test("REND-40, REND-38: a piece that lies still is neither placed nor sent again; it is when it moves on, is enlarged, another takes its slot, or a new run has one of the same number", () => {
    const way = createClearWay();
    const pieces = createPieceView(way);
    const layer = createDebrisLayer(64);
    const card = new Card();
    const group = new THREE.Group().add(layer.mesh);
    const list = Array.from({ length: 40 }, (_, i) => piece([3 * i, 5, 0]));
    let [t, size] = [1, 1];
    /** A new state and a draw 0.1 s behind it: the bytes sent; and what is drawn is what a new layer would show. */
    const draw = (now: Piece[], dt = 0.05) => {
      t += dt;
      way.note([], [], t);
      pieces.state(now, t);
      const shown = pieces.show(t - 0.1);
      layer.sync(shown, size);
      const { bytes } = card.draw(group);
      expect(card.stale(group)).toBe(0);
      const fresh = createDebrisLayer(64);
      fresh.sync(shown.map((p) => ({ ...p, id: p.id, kind: p.kind, def: p.def, pos: p.pos, q: p.q, resting: p.resting, color: p.color, moves: undefined }) as never), size);
      expect(layer.mesh.count).toBe(fresh.mesh.count);
      expect(layer.mesh.instanceMatrix.array.slice(0, 16 * fresh.mesh.count)).toEqual(fresh.mesh.instanceMatrix.array.slice(0, 16 * fresh.mesh.count));
      return bytes;
    };
    draw(list);
    for (let k = 0; k < 3; k++) draw(list);
    expect(draw(list)).toBe(0);
    // One moves on: drawn on its way for as long as the drawn moment is behind.
    put(list[20]!, 63, 5, 0);
    const sent = [draw(list), draw(list), draw(list), draw(list), draw(list)];
    expect(Math.max(...sent)).toBeGreaterThan(0);
    expect(Math.max(...sent)).toBeLessThan(40 * 64);
    expect(sent[4]).toBe(0);
    expect(pieces.show(t)[20]!.pos.x).toBe(63);
    size = 3;
    expect(draw(list)).toBeGreaterThanOrEqual(40 * 64);
    list[5]!.resting = true;
    expect(draw(list)).toBeGreaterThan(0);
    // Another in its slot, and all after it one slot on.
    list.splice(5, 1);
    expect(draw(list)).toBeGreaterThan(30 * 64);
    expect(draw(list)).toBe(0);
    // Another run: the same numbers elsewhere.
    t = 0;
    const again = list.map((p, i) => piece([3 * i, 50, 7], undefined, { id: p.id }));
    draw(again, 0);
    expect(pieces.show(0)[3]!.pos).toEqual({ x: 9, y: 50, z: 7 });
  });

  test("REND-40: heavy pieces aloft go on from where they were drawn to their new places over the pool's step; a new one is drawn at its place, and a restart begins anew", () => {
    const L = createAloftLayer(8);
    const [a, b, light] = [piece([0, 500, 0]), piece([10, 500, 0]), piece([0, 500, 9], undefined, { light: {} })];
    const x = (i: number) => L.centreAt(i)[0];
    L.sync([light, a], 1, 1, 10);
    expect(x(0)).toBe(0);
    put(a, 4, 500, 0);
    L.sync([light, a, b], 2, 1, 10.1);
    expect([x(0), x(1)]).toEqual([0, 10]);
    L.sync([light, a, b], 2, 1, 10.125);
    expect(x(0)).toBeCloseTo(1, 5);
    // A new step before it got there: on from where it is, not back.
    put(a, 9, 500, 0);
    L.sync([a, b], 3, 1, 10.15);
    expect(x(0)).toBeCloseTo(2, 5);
    L.sync([a, b], 3, 1, 10.25);
    expect([x(0), x(1)]).toEqual([expect.closeTo(9, 5), 10]);
    // Enlarged between two steps: the same places.
    put(b, 20, 500, 0);
    L.sync([a, b], 4, 1, 10.35);
    L.sync([a, b], 4, 1, 10.4);
    const was = x(1);
    L.sync([a, b], 4, 3, 10.4);
    expect(x(1)).toBeCloseTo(was, 5);
    // Another run.
    put(a, 700, 500, 0);
    L.sync([a], 1, 3, 0);
    expect(x(0)).toBe(700);
  });
});

describe("Spec 06 v1.46 — nothing done for what isn't seen", () => {
  test("REND-41: dust shown again after the storm view hid it is what carrying it all along would have left: as many, as high, as far out, ahead of nothing the tornado's age allows", () => {
    const wind = baseState({ vMax: 70, rMax: 250, velocity: { x: 15, z: 5 } });
    const at = (t: number) => ({ ...wind, center: { x: 15 * t, z: 5 * t } });
    const seen = (f: TracerField, t: number) => {
      const s = at(t);
      const out: { r: number; y: number }[] = [];
      for (let i = 0; i < f.inUse; i++) if (f.isAlive(i)) out.push({ r: Math.hypot(f.positions[3 * i]! - s.center.x, f.positions[3 * i + 2]! - s.center.z), y: f.positions[3 * i + 1]! });
      return out;
    };
    const part = (l: { r: number; y: number }[], key: "r" | "y", q: number) => l.map((p) => p[key]).sort((a, b) => a - b)[Math.floor(q * l.length)]!;
    const carried = new TracerField(8000, 5);
    for (let t = 0; t < 45; t += 1 / 20) carried.update(1 / 20, at(t), "open", 1200);
    const filled = new TracerField(8000, 6);
    filled.fill(45, at(45), "open", 1200);
    const [a, b] = [seen(carried, 45), seen(filled, 45)];
    expect(filled.target).toBe(carried.target);
    expect(b.length / a.length).toBeGreaterThan(0.9);
    expect(b.length / a.length).toBeLessThan(1.1);
    for (const key of ["r", "y"] as const) for (const q of [0.25, 0.5, 0.75]) expect(Math.abs(part(b, key, q) / part(a, key, q) - 1), `${key} at ${q}`).toBeLessThan(0.15);
    // A tornado two seconds old has raised nothing older; one with no wind, nothing.
    filled.fill(2, at(2), "open", 1200);
    expect(Math.max(...Array.from(filled.age.slice(0, filled.inUse)))).toBeLessThanOrEqual(2);
    filled.fill(60, { ...at(60), vMax: 0 }, "open", 1200);
    expect(filled.inUse).toBe(0);
  });

  test("REND-42: the plain picture goes through a target with four samples a pixel, colored as the screen is, the buffer's size; nothing else does, and it is given back when the storm view draws", () => {
    const calls: [THREE.Object3D, THREE.WebGLRenderTarget | null][] = [];
    let on: THREE.WebGLRenderTarget | null = null;
    const size = { x: 800, y: 600 };
    const renderer = {
      outputColorSpace: THREE.SRGBColorSpace,
      getDrawingBufferSize: (v: THREE.Vector2) => v.set(size.x, size.y),
      setRenderTarget: (t: THREE.WebGLRenderTarget | null) => void (on = t),
      render: (s: THREE.Object3D) => void calls.push([s, on]),
    } as unknown as THREE.WebGLRenderer;
    const screen = createSmoothScreen(renderer);
    const [scene, eye] = [new THREE.Scene(), new THREE.Camera()];
    screen.release();
    screen.render(scene, eye);
    const [[drawn, target], [, page]] = calls as [[THREE.Object3D, THREE.WebGLRenderTarget], [THREE.Object3D, null]];
    expect([drawn, page]).toEqual([scene, null]);
    expect([target.samples, target.width, target.height, target.depthBuffer, target.texture.colorSpace]).toEqual([4, 800, 600, true, THREE.SRGBColorSpace]);
    expect((target as { isXRRenderTarget?: boolean }).isXRRenderTarget).toBe(true);
    // (Its samples and its picture in one format, or the graphics card doesn't merge them and the screen stays black.)
    expect(target.texture.internalFormat).toBe("RGBA8");
    // The same one next time, at the window's new size; another after it was given back.
    let gone = 0;
    size.x = 1024;
    screen.render(scene, eye);
    target.addEventListener("dispose", () => gone++);
    expect([calls[2]![1], target.width]).toEqual([target, 1024]);
    screen.release();
    screen.release();
    expect(gone).toBe(1);
    screen.render(scene, eye);
    expect(calls[4]![1]).not.toBe(target);
  });
});

describe("Spec 06 v1.47 — the ground track sent a part at a time", () => {
  /** A graphics card that holds what it is sent, as three.js sends it: a new texture whole (unless marked as not ready), then rows. */
  const card = () => {
    const held = new Map<THREE.DataTexture, { version: number; data: Uint8Array }>();
    const most = { rows: 0, whole: 0 };
    const bind = (t: THREE.DataTexture) => {
      const had = held.get(t);
      if (had?.version === t.version) return had.data;
      const data = had?.data ?? new Uint8Array((t.image.data as Uint8Array).length);
      if (t.source.dataReady) {
        data.set(t.image.data as Uint8Array);
        most.whole = Math.max(most.whole, t.image.height);
      }
      held.set(t, { version: t.version, data });
      return data;
    };
    const send = (t: THREE.DataTexture, from: number, to: number) => {
      const row = t.image.data.length / t.image.height;
      bind(t).set((t.image.data as Uint8Array).subarray(from * row, to * row), from * row);
      most.rows = Math.max(most.rows, to - from);
    };
    return { bind, send, most, lose: () => held.clear() };
  };
  const CELLS = 1024;
  let serial = 0;
  const tile = (ti: number, tj: number) => {
    const k = ++serial;
    return {
      ti, tj, version: 1, cover: new Uint8Array(CELLS), strengths: { kv: new Float32Array(CELLS).fill(1), ks: new Float32Array(CELLS).fill(1) }, state: new Uint8Array(CELLS),
      peak: new Float32Array(CELLS).fill(20 + (k % 50)), dir: new Uint8Array(CELLS).fill(k % 256), dose: new Float32Array(CELLS).fill(k % 7), mark: new Uint8Array(CELLS).fill((k * 13) % 256),
    } as unknown as TrackTile;
  };
  /** What the ground's shader reads for a tile: its row of the atlas by way of the index (null: nothing there). */
  const drawn = (l: TrackLayer, c: ReturnType<typeof card>, t: TrackTile) => {
    const u = l.uniforms;
    const size = u.trackIdx.value.x;
    const e = c.bind(u.trackIndex.value).subarray(4 * ((t.ti & (size - 1)) + (t.tj & (size - 1)) * size));
    if (e[2]! < 128) return null;
    const s = e[0]! + 256 * e[1]!;
    return { texels: [...c.bind(u.trackAtlas.value).subarray(4 * CELLS * s, 4 * CELLS * (s + 1))], peaks: [...c.bind(u.trackPeak.value).subarray(CELLS * s, CELLS * (s + 1))] };
  };

  test("REND-43: every changed tile of the ground track is drawn as it is within half a second, a few rows a draw; so after more tiles than there was room for, another town, a lost graphics context and the peak-wind layer switched on", () => {
    let clock = 1000;
    const now = vi.spyOn(performance, "now").mockImplementation(() => clock);
    try {
      const c = card();
      const l = new TrackLayer(c.send);
      l.setPeakWind(true);
      const list = Array.from({ length: 50 }, (_, k) => tile((k % 10) - 5, Math.floor(k / 10)));
      const track = { list, version: 1 };
      const draw = (n: number, tr = track) => {
        for (let k = 0; k < n; k++) {
          clock += 1000 / 60;
          l.sync(tr as unknown as GroundTrack);
          for (const t of [l.uniforms.trackAtlas.value, l.uniforms.trackPeak.value, l.uniforms.trackIndex.value]) c.bind(t);
        }
      };
      const check = (of: readonly TrackTile[], peaks = true) => {
        for (const t of of) {
          const d = drawn(l, c, t);
          expect(d?.texels).toEqual([...trackTexels(t)]);
          if (peaks) expect(d!.peaks).toEqual([...peakTexels(t)]);
        }
      };
      draw(1);
      expect(list.some((t) => drawn(l, c, t) === null), "not all at once").toBe(true);
      draw(29);
      check(list);
      // Some change, and go on changing at every draw.
      for (let k = 0; k < 60; k++) {
        for (const t of list.slice(10, 30)) {
          t.peak.fill(30 + (k % 40));
          t.version++;
        }
        track.version++;
        draw(1);
      }
      draw(30);
      check(list);
      // More than there is room for: the old ones stay drawn all the while, and what has changed since is drawn too.
      const old = list.slice();
      const before = new Map(old.map((t) => [t, drawn(l, c, t)!.texels]));
      for (let k = 0; k < 400; k++) list.push(tile((k % 40) - 20, 10 + Math.floor(k / 40)));
      track.version++;
      const atlas = l.uniforms.trackAtlas.value;
      let steps = 0;
      while (l.uniforms.trackAtlas.value === atlas && steps++ < 60) {
        draw(1);
        for (const t of old.slice(0, 5)) expect(drawn(l, c, t)!.texels).toEqual(before.get(t));
      }
      draw(30);
      check(list);
      expect(c.most.rows, "rows in one go").toBeLessThanOrEqual(2 * TRACK_DRAW.rows);
      expect(c.most.whole, "but for the first, small one and the index nothing goes whole").toBeLessThanOrEqual(Math.max(64, l.uniforms.trackIndex.value.image.height));
      // A lost graphics context: what is in use goes again, whole; one on its way starts over.
      c.lose();
      l.restored();
      draw(1);
      check(list);
      for (let k = 0; k < 900; k++) list.push(tile((k % 40) - 20, 20 + Math.floor(k / 40)));
      track.version++;
      draw(18);
      c.lose();
      l.restored();
      draw(60);
      check(list);
      // The peak-wind layer: not sent while it is off, right at once when it is switched on.
      l.setPeakWind(false);
      list[3]!.peak.fill(77);
      list[3]!.version++;
      track.version++;
      draw(30);
      check(list.slice(0, 5), false);
      expect(drawn(l, c, list[3]!)!.peaks).not.toEqual([...peakTexels(list[3]!)]);
      l.setPeakWind(true);
      draw(1);
      check(list.slice(0, 5));
      // Another town, in the middle of a round: nothing of the old one is left at once, and the new one's tiles come.
      for (const t of list) t.version++;
      track.version++;
      draw(16);
      const other = { list: [tile(0, 0), tile(3, 3)], version: 1 };
      draw(1, other);
      expect(drawn(l, c, list[7]!)).toBeNull();
      draw(30, other);
      check(other.list);
      expect(drawn(l, c, list[7]!)).toBeNull();
    } finally {
      now.mockRestore();
    }
  });

  test("REND-56: of a path longer than there are rows for, the tiles nearest to the camera are drawn, far from the middle of the map too, and the others again when it comes back", () => {
    let clock = 1000;
    const now = vi.spyOn(performance, "now").mockImplementation(() => clock);
    try {
      const c = card();
      const l = new TrackLayer(c.send, 128);
      // 50 km, a tile or two wide; the storm goes along it, and the camera with it.
      const all = Array.from({ length: 780 }, (_, k) => tile(k - 390, k % 7 === 0 ? 3 : 2));
      const track = { list: [] as TrackTile[], version: 1 };
      const draw = (x: number, n: number) => {
        for (let k = 0; k < n; k++) {
          clock += 1000 / 60;
          l.sync(track as unknown as GroundTrack, { x, z: 160 });
          for (const t of [l.uniforms.trackAtlas.value, l.uniforms.trackPeak.value, l.uniforms.trackIndex.value]) c.bind(t);
        }
      };
      const middle = (t: TrackTile) => (t.ti + 0.5) * 64;
      let gone = 0;
      const check = (x: number) => {
        const near = track.list.filter((t) => Math.abs(middle(t) - x) < 3400);
        expect(near.length).toBeGreaterThan(50);
        for (const t of near) expect(drawn(l, c, t)?.texels, `tile ${t.ti} from ${x}`).toEqual([...trackTexels(t)]);
        // (128 tiles are 8.2 km, all to one side at the end of the path. The index tells tiles apart within 16 km of the camera.)
        const far = track.list.filter((t) => Math.abs(middle(t) - x) > 8700 && Math.abs(middle(t) - x) < 15_800);
        for (const t of far) expect(drawn(l, c, t) === null, `tile ${t.ti} from ${x}`).toBe(true);
        gone += far.length;
      };
      for (let k = 0; k < all.length; k += 10) {
        track.list.push(...all.slice(k, k + 10));
        track.version++;
        draw(middle(all[k]!), 30);
        if (k % 100 === 0 && k > 100) check(middle(all[k]!));
      }
      expect(l.uniforms.trackAtlas.value.image.height).toBe(128);
      // Back along it, and to its middle in one jump.
      for (const x of [15_000, -20_000, 0]) {
        draw(x, 40);
        check(x);
      }
      expect(gone).toBeGreaterThan(500);
    } finally {
      now.mockRestore();
    }
  });

  test("REND-43: the rows are sent as they are, and the graphics card is asked nothing on the way (an answer waits for it to catch up)", () => {
    const calls: unknown[][] = [];
    const gl = new Proxy({} as Record<string, unknown>, {
      get: (_, k: string) => (/^[A-Z]/.test(k) ? k : /^(get|is|check)/.test(k) ? () => expect.unreachable(k) : (...a: unknown[]) => void (k === "texSubImage2D" && calls.push(a))),
    });
    const made = new Set<THREE.Texture>();
    const renderer = {
      getContext: () => gl,
      initTexture: (t: THREE.Texture) => made.add(t),
      properties: { get: (t: THREE.Texture) => (made.has(t) ? { __webglTexture: t } : {}) },
      state: { bindTexture: () => {}, unbindTexture: () => {} },
    } as unknown as THREE.WebGLRenderer;
    const send = rowSender(renderer);
    const [four, one] = [new THREE.DataTexture(new Uint8Array(4 * 8 * 16), 8, 16, THREE.RGBAFormat), new THREE.DataTexture(new Uint8Array(8 * 16), 8, 16, THREE.RedFormat)];
    send(four, 3, 5);
    send(one, 3, 5);
    expect(calls).toEqual([
      ["TEXTURE_2D", 0, 0, 3, 8, 2, "RGBA", "UNSIGNED_BYTE", four.image.data, 96],
      ["TEXTURE_2D", 0, 0, 3, 8, 2, "RED", "UNSIGNED_BYTE", one.image.data, 24],
    ]);
  });
});
