/**
 * Whether a tractor with a 53 ft trailer can use a site's docks (Spec 24, TOWN-56): in by the trucks' way, past the dock, back against it, and out again
 * forward, all of it on open pavement and clear of the trailers that stand at the other docks. Rolling without slip: the tractor's rear axle goes where it
 * points, the trailer's follows its pin. Backing in is driving out played backward, so both ways into the pose from which it backs are driven forward.
 */
import { VEHICLES } from "../../src/config/vehicles";
import { LOTS } from "../../src/config/towns";
import { bayCenter, blockToWorld, layoutBlock } from "../../src/core/blocks/layout";
import { createRng } from "../../src/sim/rng";
import type { Site } from "../../src/sim/towns/sites";
import { stallsOf, truckDocks } from "../../src/sim/vehicles";
import { groundOf } from "./lotEnds";

/** AASHTO's design truck WB-67, by the tractor's rear axle and the pin over it (m): the tractor's wheelbase and front overhang, the trailer from its pin to
 *  its axles, the tightest turn of the tractor's rear axle (12.5 m at the front one's middle). */
const TRUCK = { wheelbase: 5.94, nose: 1.22, tail: 1, pin: 0.9, axles: 12.5, turn: 11, half: VEHICLES.trailer.width / 2, long: VEHICLES.trailer.length } as const;
/** The trailer's rear stands this far from the wall (as `lotVehicles` puts it). */
const OFF = 0.6;
/** At most this much between the bends of tractor and trailer when it stops and when it starts back, and ever (rad). */
const MATCH = 0.18;
const MOST = 1.5;

interface Pose { x: number; z: number; h: number; t: number }
/** One more piece of the way: so far (m), so tight (1/m). */
type Leg = readonly [length: number, bend: number];

export interface DockVisit {
  /** A door, or a place in the trailers' row; where, along the site's own axes. */
  door: boolean;
  at: string;
  in: boolean;
  out: boolean;
}

export function dockVisits(s: Site): DockVisit[] {
  const step = 0.25;
  const g = groundOf(s, step);
  const [c, i] = [Math.cos(s.yaw), Math.sin(s.yaw)];
  const local = (x: number, z: number) => ({ x: (x - s.x) * c - (z - s.z) * i, z: (x - s.x) * i + (z - s.z) * c });
  const turned = (dx: number, dz: number) => Math.atan2(dx * i + dz * c, dx * c - dz * i);
  // Docks, and the places of the trailers' rows: the middle of the wall or line there, and the way out.
  const docks: { x: number; z: number; h: number; door: boolean }[] = [];
  for (const b of s.blocks) {
    if (!truckDocks(b)) continue;
    for (const w of layoutBlock(b, createRng(b.seed)).bays) {
      if (!w.door) continue;
      const [f, out] = [bayCenter(b, w, 0), { ...bayCenter(b, w, 0) }];
      out.x += w.face === 0 ? 1 : w.face === 2 ? -1 : 0;
      out.z += w.face === 1 ? 1 : w.face === 3 ? -1 : 0;
      const [p, q] = [blockToWorld(b, f.x, 0, f.z), blockToWorld(b, out.x, 0, out.z)];
      docks.push({ ...local(p.x, p.z), h: turned(q.x - p.x, q.z - p.z), door: true });
    }
  }
  for (const p of s.pads.filter((q) => q.trailers)) for (const q of stallsOf(p)) docks.push({ ...local(q.x + q.dx * p.half, q.z + q.dz * p.half), h: turned(-q.dx, -q.dz), door: false });
  const way = s.ways.find((w) => w.half === LOTS.court.wayHalf);
  if (!way) return docks.map((d) => ({ door: d.door, at: "", in: false, out: false }));
  const gate = local(way.x, way.z);

  /** Trailers standing at the other places. */
  const others = (dock: number) => {
    const taken = new Uint8Array(g.of.length);
    docks.forEach((d, k) => {
      if (k === dock) return;
      const [ux, uz] = [Math.cos(d.h), Math.sin(d.h)];
      for (let a = 0; a <= TRUCK.long; a += step / 2)
        for (let b = -TRUCK.half; b <= TRUCK.half; b += step / 2) {
          const [m, n] = [Math.floor((d.x + (OFF + a) * ux - b * uz + s.w / 2) / step), Math.floor((d.z + (OFF + a) * uz + b * ux) / step)];
          if (m >= 0 && n >= 0 && m < g.nx && n < g.nz) taken[m + n * g.nx] = 1;
        }
    });
    return taken;
  };
  const own = new Uint8Array(g.of.length);
  const free = (taken: Uint8Array, x: number, z: number) => {
    // (On its way in from the street it is still off the site's land.)
    if (z < gate.z) return Math.abs(x - gate.x) < LOTS.court.wayHalf;
    const [m, n] = [Math.floor((x + s.w / 2) / step), Math.floor(z / step)];
    if (m < 0 || n < 0 || m >= g.nx || n >= g.nz) return false;
    const k = m + n * g.nx;
    return (g.of[k] === 1 || (g.of[k] === 2 && own[k] === 1)) && !taken[k];
  };
  const box = (taken: Uint8Array, x: number, z: number, h: number, from: number, to: number) => {
    const [ux, uz] = [Math.cos(h), Math.sin(h)];
    for (let q = 0; q <= 8; q++) {
      const a = from + ((to - from) * q) / 8;
      for (const b of [-TRUCK.half, TRUCK.half]) if (!free(taken, x + a * ux - b * uz, z + a * uz + b * ux)) return false;
    }
    return true;
  };
  const fits = (taken: Uint8Array, p: Pose) => box(taken, p.x, p.z, p.h, -TRUCK.tail, TRUCK.wheelbase + TRUCK.nose) && box(taken, p.x, p.z, p.t, TRUCK.pin - TRUCK.long, TRUCK.pin);
  /** Drives these legs; where it ends, or null once it leaves the pavement or folds up. */
  const drive = (taken: Uint8Array, from: Pose, legs: readonly Leg[]): Pose | null => {
    const p = { ...from };
    let since = 1;
    for (const [length, bend] of legs) {
      const n = Math.ceil(length / 0.5);
      const ds = length / Math.max(n, 1);
      for (let k = 0; k < n; k++) {
        p.h += (bend * ds) / 2;
        p.x += Math.cos(p.h) * ds;
        p.z += Math.sin(p.h) * ds;
        p.h += (bend * ds) / 2;
        p.t += (Math.sin(p.h - p.t) / TRUCK.axles) * ds;
        if (Math.abs(p.h - p.t) > MOST) return null;
        if ((since += ds) >= 0.99 && ((since = 0), !fits(taken, p))) return null;
      }
    }
    return fits(taken, p) ? p : null;
  };
  const bent = (p: Pose) => Math.atan2(Math.sin(p.h - p.t), Math.cos(p.h - p.t));

  return docks.map((d, dock) => {
    own.fill(0);
    for (let a = 0; a <= TRUCK.long + 1; a += step / 2)
      for (let b = -2; b <= 2; b += step / 2) {
        const [m, n] = [Math.floor((d.x + a * Math.cos(d.h) - b * Math.sin(d.h) + s.w / 2) / step), Math.floor((d.z + a * Math.sin(d.h) + b * Math.cos(d.h)) / step)];
        if (m >= 0 && n >= 0 && m < g.nx && n < g.nz) own[m + n * g.nx] = 1;
      }
    const taken = others(dock);
    const pin = OFF + TRUCK.long - TRUCK.pin;
    const start: Pose = { x: d.x + pin * Math.cos(d.h), z: d.z + pin * Math.sin(d.h), h: d.h, t: d.h };
    const IN = Math.PI / 2;
    const turns = [TRUCK.turn, 13, 16];
    let [into, away] = [false, false];
    for (const side of [1, -1]) for (const R of turns) for (const angle of [90, 75, 60, 45, 30]) for (let s0 = 0; s0 <= 12 && !into; s0 += 1.5) for (const tail of [0, 6, 12, 18, 24]) {
      if (into) break;
      const a = (angle * Math.PI) / 180;
      const p = drive(taken, start, [[s0, 0], [R * a, side / R], [tail, 0]]);
      if (!p) break;
      // The way there from the street: straight in along +z, a turn to this heading, straight on.
      const beta = Math.atan2(Math.sin(p.h - IN), Math.cos(p.h - IN));
      for (const Q of turns) {
        if (into) break;
        // (Only one who drives straight in must have the right line from the start.)
        for (const x of Math.abs(beta) < 0.01 ? [0, -1.8, 1.8, -3.6, 3.6] : [0]) {
          const from = gate.x + x;
          // (Looking along +z, a turn by beta > 0 goes toward −x.)
          const over = -Math.sign(beta) * Q * (1 - Math.cos(beta));
          let on = 0;
          if (Math.abs(beta) < 0.01) {
            if (Math.abs(p.x - from) > 0.9) continue;
          } else {
            on = (p.x - from - over) / -Math.sin(beta);
            if (on < 0) continue;
          }
          const turnAt = p.z - on * Math.cos(beta) - Q * Math.abs(Math.sin(beta));
          if (turnAt < gate.z) continue;
          const q = drive(taken, { x: from, z: gate.z - 8, h: IN, t: IN }, [[turnAt - gate.z + 8, 0], [Q * Math.abs(beta), Math.sign(beta) / Q], [on, 0]]);
          if (q && Math.abs(bent(q) - bent(p)) < MATCH) {
            into = true;
            break;
          }
        }
      }
    }
    // Out: a turn (or two with a straight between) to face the street in line with the way.
    const to = Math.atan2(Math.sin(-IN - d.h), Math.cos(-IN - d.h));
    for (const side of [1, -1]) for (const R of turns) for (let s0 = 0; s0 <= 14 && !away; s0 += 1.5) for (const x of [0, -1.8, 1.8, -3.6, 3.6]) {
      if (away) break;
      const target = gate.x + x;
      const all = side * to > 0.01 ? Math.abs(to) : 2 * Math.PI - Math.abs(to);
      if (all > 1.2 * Math.PI) continue;
      let legs: Leg[];
      if (Math.abs(all - Math.PI) < 0.02) {
        // From straight away to straight back.
        const across = (target - start.x) * -Math.sin(d.h) * side;
        const mid = Math.abs(target - start.x) - 2 * R;
        if (across < 0 || mid < 0) continue;
        legs = [[s0, 0], [(R * Math.PI) / 2, side / R], [mid, 0], [(R * Math.PI) / 2, side / R]];
      } else {
        // (Straight out as far as it takes to end in line.)
        const need = Math.abs(target - start.x) - R;
        if (need < 0 || s0 > 0 || Math.sign(target - start.x) !== Math.sign(Math.cos(d.h))) continue;
        legs = [[need, 0], [R * all, side / R]];
      }
      const p = drive(taken, start, legs);
      if (p && drive(taken, p, [[Math.max(0, p.z - gate.z), 0]])) away = true;
    }
    return { door: d.door, at: `${d.x.toFixed(0)}, ${d.z.toFixed(0)}`, in: into, out: d.door ? away : true };
  });
}
/** What is wrong with a site for the trucks that come to it. */
export const truckFaults = (s: Site): string[] => dockVisits(s).flatMap((v) => [...(v.in ? [] : ["a dock no truck can back up to"]), ...(v.out ? [] : ["a dock no truck gets away from"])]);
