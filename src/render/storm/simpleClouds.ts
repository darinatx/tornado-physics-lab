/**
 * The storm's clouds as parcels (Spec 11, "Clouds: parcels").
 *
 * Each cloud element is a parcel carried by a kinematic storm wind field, splatted into the
 * volume renderer's density grids as a smooth ellipsoid. The storm grows because the parcels do: they condense at the cloud base,
 * ride the updraft up (turning with the mesocyclone), stop at the tower's current top and either
 * evaporate (a growing cumulus) or spread out downshear as the anvil once the top reaches the
 * tropopause. Low-level inflow parcels stream in along the forward flank and the inflow bands and
 * join the updraft at its base. The wall cloud is rain-cooled air condensing below the base and
 * rising into it; the RFD's clear slot evaporates whatever drifts into it; the flanking line is a
 * row of smaller updrafts on the rear-flank gust front.
 *
 * Storm frame, km: x east, y north, h up, origin at the mesocyclone. Rendered through the storm
 * frame → world matrix, so the attribute order is (x, h, -y).
 */
import { addParcels } from "./footprint";
import type { GridLayout } from "./footprint";
import * as THREE from "three";
import { STORM_LOOK } from "../../config/render";
import { bandPoint, PGRID, sampleGrid, type StormState } from "../../core/storm";
import type { SimpleGrowth } from "../../core/storm";

export interface CloudEnv {
  g: SimpleGrowth;
  st: StormState;
  baseH: number; // km
  wallLower: number; // km the wall cloud hangs below the base
  flank: number; // the preset's flanking-line strength x the life cycle's
  precip: Float32Array; // PGRID echo
  slot: Float32Array; // PGRID clear slot
  /** The drawn tornado: its axis at the ground (km), core radius (km) and peak wind (m/s). Without it, the storm's place for one. */
  tor?: { x: number; y: number; rk: number; v: number };
}

const TOWER = 0, ANVIL = 1, INFLOW = 2, FFC = 3, WALL = 4, FLANK = 5, BASE = 6, CU = 7, TAIL = 8, GLAC = 9;
/** Console debugging: bit k draws parcel kind k (TOWER 0, ANVIL 1, INFLOW 2, FFC 3, WALL 4, FLANK 5, BASE 6, CU 7, TAIL 8, GLAC 9). */
export const debugKinds = { mask: 0x3ff };
/** The low-level turning (rad/s) at `r` km from the tornado's axis (Spec 11 v2.13, STORM-35): a tight low-level mesocyclone, `k` (0..1) of
 *  it formed, there before the tornado too; then the tornado's own swirl (`vt` m/s at `rt` km). */
export const lowSpin = (r: number, k: number, vt: number, rt: number): number => {
  const { v, r0, r1 } = STORM_LOOK.lowMeso;
  const vm = v * k * Math.min(r / r0, 1) * Math.min(r1 / r, 1);
  const vs = vt * (r < rt ? r / rt : rt / r) * 0.6;
  return Math.min((vm + vs) / (Math.max(r, 0.15) * 1000), 0.07);
};
const SMOOTH_KIND = [false, true, true, true, false, false, true, false, false, true];
/** Parcel mode: how laminar each kind renders (TOWER, ANVIL, INFLOW, FFC, WALL, FLANK, BASE, CU, TAIL, GLAC). */
const LAMINAR = [0, 1, 0, 0.2, 0, 0, 0, 0, 0.2, 0.8]; // (FFC: smoothed, it read as stacked lenses from the north)
const CAP = STORM_LOOK.pieces;
/** A tower piece of the neck (its `aux`), and the wall cloud's (scud; the collar round the funnel). */
const NECK = 9, SCUD = 1, COLLAR = 2;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------- the parcels ----------------
class Parcels {
  n = 0;
  kind = new Uint8Array(CAP);
  x = new Float32Array(CAP);
  y = new Float32Array(CAP);
  h = new Float32Array(CAP);
  r = new Float32Array(CAP); // current drawn radius, km
  f = new Float32Array(CAP); // size factor
  age = new Float32Array(CAP);
  life = new Float32Array(CAP);
  dieT = new Float32Array(CAP); // > 0: evaporating, seconds left
  dieDur = new Float32Array(CAP);
  squash = new Float32Array(CAP);
  yaw = new Float32Array(CAP);
  tint = new Float32Array(CAP);
  q = new Float32Array(CAP); // tower: fraction of the tower radius; inflow: lateral offset km
  th = new Float32Array(CAP); // tower: angle round the axis; anvil: height offset
  top = new Float32Array(CAP); // personal top (km)
  s = new Float32Array(CAP); // inflow: distance along its path
  aux = new Int8Array(CAP);
  op = new Float32Array(CAP); // opacity 0..1 (thin cloud is see-through)
  rm = new Float32Array(CAP); // full radius (km)
  env = new Float32Array(CAP); // 0..1 condensing / evaporating
  cr = new Float32Array(CAP); // tower: its thermal's centre, fraction of the tower radius from the axis
  cphi = new Float32Array(CAP); // tower: its thermal's centre angle
  tr = new Float32Array(CAP); // tower: its thermal's radius, fraction of the tower radius
  add(kind: number, x: number, y: number, h: number, f: number, rnd: () => number): number {
    if (this.n >= CAP) return -1;
    const i = this.n++;
    this.kind[i] = kind;
    this.x[i] = x;
    this.y[i] = y;
    this.h[i] = h;
    this.f[i] = f;
    this.r[i] = 0;
    this.age[i] = 0;
    this.life[i] = 1e9;
    this.dieT[i] = 0;
    this.dieDur[i] = 1;
    this.squash[i] = 1;
    this.yaw[i] = rnd() * 6.283;
    this.tint[i] = 0;
    this.q[i] = 0;
    this.th[i] = 0;
    this.top[i] = 0;
    this.s[i] = 0;
    this.aux[i] = 0;
    this.op[i] = 1;
    this.cr[i] = 0;
    this.cphi[i] = 0;
    this.tr[i] = 0;
    return i;
  }
  remove(i: number): void {
    const j = --this.n;
    if (i === j) return;
    for (const a of [this.kind, this.x, this.y, this.h, this.r, this.f, this.age, this.life, this.dieT, this.dieDur, this.squash, this.yaw, this.tint, this.q, this.th, this.top, this.s, this.aux, this.op, this.rm, this.env, this.cr, this.cphi, this.tr]) a[i] = a[j]!;
  }
  die(i: number, dur: number): void {
    if (this.dieT[i]! > 0) return;
    this.dieT[i] = dur;
    this.dieDur[i] = dur;
  }
}

// ---------------- the storm's wind field (kinematic) ----------------
interface Frame {
  up: [number, number];
  tilt: [number, number];
  base: number;
  top: number;
  towerK: number;
  W: number; // m/s peak updraft
}
const axisAt = (F: Frame, h: number): [number, number] => [F.up[0] + F.tilt[0] * Math.max(h - F.base, 0), F.up[1] + F.tilt[1] * Math.max(h - F.base, 0)];
/** Updraft radius at height h (km): widening a little with height, and at the top as it spreads. */
const towerR = (F: Frame, h: number): number => F.towerK * (2.3 + 0.12 * Math.max(h - F.base, 0)) * (1 + 0.3 * smooth(F.top - 2.5, F.top, h) * smooth(10, 11.5, F.top));
/** Mesocyclone tangential wind (m/s) at radius r km: Rankine, R = 2 km, strongest 2-8 km up. */
const mesoV = (spin: number, r: number, h: number, base: number): number =>
  24 * spin * (r < 2 ? r / 2 : 2 / r) * smooth(base, base + 1.5, h) * (1 - smooth(8, 12.5, h));

/** `neck: false` leaves out the cloud between the wall cloud and the tower (STORM-34's test). */
export function createSimpleClouds({ neck = true }: { neck?: boolean } = {}) {
  const P = new Parcels();
  let rnd = mulberry32(1);
  let rnd2 = mulberry32(77); // the wall cloud's, scud's and neck's own (Spec 11 v2.13)
  const acc = new Float64Array(24); // spawn accumulators
  let tCells = 0;

  let shearYaw = 0;
  const sites: { x: number; y: number; s: number; age: number; life: number; k: number }[] = [];
  let accF = 0;
  /** Poisson-ish spawning for the flanking-line sites (one shared accumulator, rate summed). */
  function spawnF(rate: number, dt: number): number {
    accF += rate * dt;
    const n = Math.floor(accF);
    accF -= n;
    return n;
  }
  function spawn(k: number, rate: number, dt: number): number {
    acc[k]! += rate * dt;
    const n = Math.floor(acc[k]!);
    acc[k]! -= n;
    return n;
  }

  function step(dt: number, E: CloudEnv): void {
    const { g, st, baseH: base } = E;
    const sk = st.sk;
    const F: Frame = {
      up: sk.updraft,
      tilt: [sk.tilt[0] * (0.5 + 0.5 * g.organise), sk.tilt[1] * (0.5 + 0.5 * g.organise)],
      base,
      top: g.towerTop,
      // (the storm type's updraft width: an LP's is narrow, an HP's broad; it was the same for all)
      towerK: g.towerK * st.preset.towerScale,
      W: 22 * g.updraft,
    };
    const k = dt / 1000; // m/s * s -> km
    const shear = sk.shear;
    shearYaw = Math.atan2(shear[1], shear[0]);
    const topAx = axisAt(F, F.top);
    const wallK = Math.min(1, E.wallLower / 0.45);
    const tor = E.tor ?? { x: st.torPos[0], y: st.torPos[1], rk: 0.2, v: 0 };
    const formed = Math.min(1, tor.v / 45); // how far the tornado has formed
    // the tail and the inflow bands are cloud of rain-cooled air: none before there is rain
    const moist = smooth(0.05, 0.6, g.precipK);
    // with the updraft gone the storm evaporates from below: how high it has got (km), from 6 minutes into the decay
    const dryTop = g.min > 104 ? base - 0.3 + 4.2 * smooth(104, 119, g.min) + 5.2 * smooth(114, 133, g.min) : -1;

    // ---- spawning ----
    // The updraft rises as thermals: bubbles a few km across, each a shell of parcels that
    // condense at the base and rise together, doming out at the top (the cauliflower towers).
    // The strongest, near the axis, overshoot the tropopause and fall back.
    for (let n = spawn(0, 0.17 * g.updraft * (0.5 + 0.5 * g.towerK), dt); n > 0; n--) {
      const core = rnd() < 0.22;
      const rho = core ? 0.15 * rnd() : 0.75 * Math.sqrt(rnd());
      const phi = rnd() * 6.283;
      const tr = 0.32 + 0.3 * rnd();
      const wf = 0.85 + 0.3 * rnd();
      const top = F.top + (core ? 2.0 * g.overshoot * (0.6 + 0.4 * rnd()) : -0.7 * rnd());
      const R = towerR(F, base);
      const m = 8 + Math.floor(5 * rnd());
      for (let j = 0; j < m; j++) {
        // from the base itself, so the tower stays joined to it (higher starts floated as lumps)
        const i = P.add(TOWER, 0, 0, base + 0.05 + rnd() * 0.35, 0.8 + 0.45 * rnd(), rnd);
        if (i < 0) break;
        // filling the thermal (as a volume, a shell of parcels was hollow: you saw through it)
        P.q[i] = Math.cbrt(rnd());
        P.th[i] = rnd() * 6.283;
        P.cr[i] = rho;
        P.cphi[i] = phi;
        P.tr[i] = tr;
        P.s[i] = wf;
        P.top[i] = top;
      }
    }
    // The neck (STORM-34). The air that rises through the wall cloud stays cloud on its way up: it leans with
    // the updraft and joins the tower's rear side. (The tower stands ~2 km downshear of the tornado; without
    // the neck the wall cloud ended at ~2 km and the tower began at ~3 km, with clear air between them.)
    if (neck && wallK > 0.05) for (let n = spawn(22, 1.05 * g.updraft * Math.min(1, 1.6 * wallK) * Math.max(1, st.preset.towerScale), dt); n > 0; n--) {
      const i = P.add(TOWER, 0, 0, base + 0.35 + 0.5 * rnd2(), 0.85 + 0.45 * rnd2(), rnd2);
      if (i < 0) break;
      P.aux[i] = NECK;
      P.cr[i] = Math.sqrt(rnd2());
      P.cphi[i] = rnd2() * 6.283;
      P.s[i] = 0.8 + 0.4 * rnd2();
      P.top[i] = base + 2.7 + 1.1 * rnd2(); // where it has become part of the tower
      P.op[i] = 0.75;
      P.squash[i] = 0.8;
    }
    // the forward-flank inflow (beaver tail, along the rain's south edge) and the inflow bands
    // from the S/SE: laminar low cloud streaming in toward the updraft
    const tailL = polyLen(sk.inflow);
    // Real inflow bands are subtle: thin, broken, partly see-through lines of low cloud
    // (the beaver tail: dense enough to be one smooth band, not separate lenses)
    // (it runs along the forward flank's rain edge, fed by rain-cooled moist air: an LP has none; a
    // smaller rate still left a long smooth tube, its few parcels lasting as long)
    for (let n = spawn(1, 0.45 * g.inflowK * Math.min(1.2, st.preset.inflow) * smooth(0.3, 0.8, st.preset.inflow) * (0.35 + 0.65 * g.precipK) * moist, dt); n > 0; n--) {
      const i = P.add(INFLOW, 0, 0, base - 0.05 + 0.15 * rnd(), 1.2 + 0.8 * rnd(), rnd);
      if (i < 0) break;
      P.aux[i] = 0;
      P.s[i] = tailL * 0.55 * rnd();
      P.q[i] = (rnd() - 0.5) * 2.4;
      P.squash[i] = 0.12; // flat (1:8), a few hundred metres thick: a band, not a round tube
      P.op[i] = 0.4 + 0.25 * rnd();
    }
    sk.bands.forEach((b, bi) => {
      for (let n = spawn(2 + bi, 0.07 * b[2] * g.inflowK * st.preset.inflow * moist, dt); n > 0; n--) {
        const i = P.add(INFLOW, 0, 0, base - 0.1 + 0.15 * rnd(), 0.45 + 0.4 * rnd(), rnd);
        if (i < 0) break;
        P.aux[i] = 1 + bi;
        P.s[i] = b[1] * (0.45 + 0.55 * rnd()); // km from the band's inner end
        P.q[i] = (rnd() - 0.5) * 5 * b[3]; // a broad, broken band, not a single line
        P.squash[i] = 0.14;
        P.op[i] = 0.2 + 0.25 * rnd();
      }
    });
    // The cloud the forward flank's rain falls from, wherever the echo is (it used to cover only the
    // heavier core, so the lighter rain downstream fell out of clear air past a rounded "pillow"):
    // over heavy rain a dense mass from a lowered, rain-cooled base up toward the anvil; over light
    // rain a thinner layer, the rain falling from it.
    const ffcTall = st.preset.ffcTall;
    for (let n = spawn(5, 5 * g.precipK * st.preset.ffc, dt); n > 0; n--) {
      if (P.n > CAP - STORM_LOOK.updraftRoom) break;
      for (let tries = 0; tries < 24; tries++) {
        const x = PGRID.x0 + PGRID.size * rnd();
        const y = PGRID.y0 + PGRID.size * rnd();
        const p = sampleGrid(E.precip, x, y);
        // (only over moderate and heavier rain: the light rain downwind falls from the anvil itself;
        // a low deck over all of it stood out as a bright field of rolls beside the anvil from afar)
        if (p < 0.2 || rnd() > Math.min(1, 0.15 + p / 0.5)) continue;
        const heavy = smooth(0.15, 0.7, p);
        // its base at the storm's base (a little lower, rain-cooled, under heavy rain): the rain is drawn
        // from the ground up to just above the base, so a higher base left clear sky between the two
        const bottom = base + 0.05 - 0.12 * heavy;
        // only downshear of the updraft does the precipitation cloud tower up toward the anvil; over
        // the hook on the rear flank it stays low (a tall sunlit mass stood there)
        const sAl = (x - F.up[0]) * shear[0] + (y - F.up[1]) * shear[1];
        const tall = smooth(-1, 3, sAl);
        // (an LP's: a thin column from the base up into the anvil overhang the rain falls out of, not
        // a low cloud of its own, which stood beside the storm as a separate cumulus)
        let dep = 0.6 + (0.6 + 4.5 * Math.min(p, 1)) * tall;
        // over the heavy echo the cloud reaches up into the anvil it rains from
        dep += Math.max(0, F.top - 3.2 - base - dep) * smooth(0.45, 0.85, p) * smooth(-2, 1, sAl) * (1 - ffcTall);
        const i = P.add(FFC, x, y, bottom + rnd() * (dep + ffcTall * (Math.max(F.top - 3 - base, 0) - dep)), 1.4 + 1.0 * rnd(), rnd);
        if (i < 0) break;
        P.life[i] = 500 + 400 * rnd();
        P.tint[i] = 0.3 + 0.4 * Math.min(p, 1);
        P.squash[i] = 0.5; // (flattened to 0.28 the stacked parcels read as a pile of discs from afar)
        P.op[i] = (0.45 + 0.55 * heavy) * (1 - 0.55 * ffcTall);
        P.top[i] = bottom; // its underside (see the floor below)
        break;
      }
    }
    // the rain-free base under the updraft, turning with the low-level mesocyclone
    // (flat and broad, overlapping into one ceiling)
    for (let n = spawn(6, 0.45 * g.updraft * (0.3 + 0.7 * g.spin), dt); n > 0; n--) {
      const a = rnd() * 6.283;
      // an irregular outline, broader toward the inflow (SE), not a disc
      const lobes = 1 + 0.3 * Math.sin(2 * a + 1.3) + 0.2 * Math.sin(3 * a + 4.1) + 0.25 * Math.cos(a + 0.8);
      // (only as wide as the tower while the storm is young; it broadens as the mesocyclone forms)
      // (under the tower: the rain-free base is the updraft's underside, not a shelf sticking out
      // past it, whose sunlit top read as the rim of a saucer)
      const rr = towerR(F, base) * (0.15 + 0.75 * Math.sqrt(rnd())) * lobes;
      const ax = axisAt(F, base);
      const i = P.add(BASE, ax[0] + rr * Math.cos(a), ax[1] + rr * Math.sin(a), base + 0.1 + 0.15 * rnd(), (0.9 + 0.8 * rnd()) * Math.min(1, 0.25 + 0.75 * F.towerK * F.towerK), rnd);
      if (i < 0) break;
      P.life[i] = 400 + 300 * rnd();
      P.squash[i] = 0.25;
      P.tint[i] = 0.1;
    }
    // wall cloud: rain-cooled inflow condensing below the base and rising into it; scud; tail cloud
    if (wallK > 0.02) {
      const [wx, wy, wr] = sk.wall;
      for (let n = spawn(7, 5.5 * wallK, dt); n > 0; n--) {
        const a = rnd() * 6.283;
        const rr = wr * Math.sqrt(rnd());
        // filling the whole depth of the lowering at once (spawned only at its bottom, it was a hem)
        const i = P.add(WALL, wx + rr * Math.cos(a), wy + rr * Math.sin(a), base - E.wallLower * (1 - 0.38 * Math.max(0, Math.cos(a - Math.atan2(sk.core[1] - wy, sk.core[0] - wx))) * (rr / wr)) * rnd(), 0.45 + 0.35 * rnd(), rnd);
        if (i < 0) break;
        P.tint[i] = 0.45;
        P.squash[i] = 1.4 + 0.4 * rnd(); // narrow and tall: an abrupt block with steep sides, not a slope
        P.op[i] = 0.85 + 0.15 * rnd(); // a solid block, ragged at its edges (not a fringe of beads)
      }
      // cloud hanging down round the tornado's axis: a turning collar the funnel comes out of
      // (there before the tornado too, as the lowering it forms under)
      const [cx, cy] = [tor.x * 0.4, tor.y * 0.4];
      for (let n = spawn(20, 3.2 * wallK, dt); n > 0; n--) {
        const a = rnd2() * 6.283, u = rnd2();
        const rr = 0.12 + 1.15 * tor.rk * formed + 0.7 * Math.pow(u, 1.3);
        const i = P.add(WALL, cx + rr * Math.cos(a), cy + rr * Math.sin(a), base - E.wallLower, 0.3 + 0.2 * rnd2(), rnd2);
        if (i < 0) break;
        P.aux[i] = COLLAR;
        P.top[i] = 0.1 * Math.pow(1 - u, 1.2) * (0.75 + 0.4 * rnd2()); // how far it hangs below the wall cloud
        P.tint[i] = 0.45;
        P.squash[i] = 0.8;
        P.op[i] = 0.7 + 0.3 * rnd2();
      }
      // scud: small torn pieces forming low in the rain-cooled air, most of them on the rain side,
      // drawn in round the wall cloud and up into it
      const side = Math.atan2(sk.core[1] - wy, sk.core[0] - wx);
      for (let n = spawn(21, 1.0 * wallK, dt); n > 0; n--) {
        const a = rnd2() < 0.8 ? side + (rnd2() - 0.5) * 2.4 : rnd2() * 6.283;
        const rr = 0.5 + wr * (0.3 + 0.8 * Math.sqrt(rnd2()));
        const hang = 0.08 + 0.3 * rnd2(), size = 0.65 + 0.7 * rnd2() * rnd2();
        // a torn scrap: a few uneven pieces together, not one smooth lens
        for (let q = 0; q < 3; q++) {
          const o = q * 0.13 * size;
          const i = P.add(WALL, wx + rr * Math.cos(a) + (rnd2() - 0.5) * 4 * o, wy + rr * Math.sin(a) + (rnd2() - 0.5) * 4 * o, base - E.wallLower - 0.4, size * (1 - 0.22 * q) * (0.8 + 0.4 * rnd2()), rnd2);
          if (i < 0) break;
          P.aux[i] = 1;
          P.top[i] = Math.max(0.05, hang + (rnd2() - 0.35) * 2.2 * o); // hanging this far below the wall cloud's bottom at first
          P.tint[i] = 0.5;
          P.op[i] = 0.4 + 0.24 * rnd2(); // thin: torn by the billows into wisps
        }
      }

      const dx = sk.core[0] - wx, dy = sk.core[1] - wy, dl = Math.hypot(dx, dy) || 1;
      // the tail cloud: a ragged band from the rain side into the wall cloud (more and bigger
      // parcels than before: it didn't show)
      // (fed by rain-cooled moist air from the forward flank: an LP's dry low levels give little)
      for (let n = spawn(9, st.preset.inflow < 0.3 ? 0 : 1.6 * wallK * Math.min(1, st.preset.inflow), dt); n > 0; n--) {
        const d = wr + 0.3 + 6.5 * rnd();
        const off = (rnd() - 0.5) * 0.8;
        const i = P.add(TAIL, wx + (dx / dl) * d - (dy / dl) * off, wy + (dy / dl) * d + (dx / dl) * off, base - 0.55 * E.wallLower + 0.12 * rnd(), 0.8 + 0.4 * rnd(), rnd);
        if (i < 0) break;
        P.squash[i] = 0.45;
        P.tint[i] = 0.4;
        P.op[i] = 0.7 + 0.3 * rnd();
      }
    }
    // Flanking line: one continuous line of cumulus along the rear-flank gust front, where the
    // outflow lifts the inflow air. Towers bubble up anywhere along it, side by side, tallest next
    // to the main updraft and stepping down to the SW (a staircase), on a low band of cloud
    // along the whole gust front; they drift in toward the updraft and merge with it.
    if (E.flank > 0.02) {
      const L = polyLen(sk.rfgf);
      // tower sites: each fed from the base for 10-17 min, so it stands on the base as a column
      // (single bubbles rose off it and left an arch of sky under the line)
      for (let n = spawn(10, 0.014 * E.flank, dt); n > 0; n--) {
        const sAl = (0.1 + 0.9 * rnd()) * L; // (not under the main updraft itself)
        const [cx, cy] = polyAt(sk.rfgf, sAl, 0);
        const off = (rnd() - 0.5) * 1.0;
        sites.push({ x: cx + off * 0.7, y: cy - off * 0.7, s: sAl / L, age: 0, life: 600 + 400 * rnd(), k: 0.8 + 0.4 * rnd() });
      }
      for (let si = sites.length - 1; si >= 0; si--) {
        const st2 = sites[si]!;
        st2.age += dt;
        // drifting in along the line toward the updraft, growing taller as it goes
        const dx = F.up[0] - st2.x, dy = F.up[1] - st2.y, dl = Math.hypot(dx, dy) || 1;
        st2.x += (dx / dl) * 3 * k;
        st2.y += (dy / dl) * 3 * k;
        st2.s = Math.max(0, st2.s - (3 * k) / L);
        if (st2.age > st2.life || dl < 2.5) {
          sites.splice(si, 1);
          continue;
        }
        const u = st2.s;
        const grown = smooth(0, 240, st2.age) * (1 - smooth(st2.life - 120, st2.life, st2.age));
        const top = base + (0.7 + 6.3 * Math.pow(1 - u, 1.3)) * E.flank * st2.k * (0.3 + 0.7 * grown);
        const size = 1.5 - 0.6 * u;
        for (let n = spawnF(0.2 * size * grown, dt); n > 0; n--) {
          const a = rnd() * 6.283, rr = size * 0.6 * Math.sqrt(rnd());
          const i = P.add(FLANK, st2.x + rr * Math.cos(a), st2.y + rr * Math.sin(a), base + 0.05 + 0.2 * rnd(), 0.8 + 0.4 * rnd(), rnd);
          if (i < 0) break;
          P.top[i] = top * (0.9 + 0.1 * rnd());
          P.q[i] = size;
        }
      }
      // the low band along the gust front that the towers rise from
      for (let n = spawn(11, 0.8 * E.flank * Math.min(1, E.flank / 0.6), dt); n > 0; n--) {
        const sAl = (0.05 + 0.95 * rnd()) * L;
        const [cx, cy] = polyAt(sk.rfgf, sAl, (rnd() - 0.5) * 1.4);
        const i = P.add(FLANK, cx, cy, base + 0.05 + 0.25 * rnd(), 0.7 + 0.7 * rnd(), rnd); // uneven, not a tube
        if (i < 0) break;
        P.aux[i] = 1; // the band: doesn't rise
        P.life[i] = 300 + 250 * rnd();
        P.q[i] = 1.2;
        P.squash[i] = 0.55;
      }
    }
    // the field of small cumulus round the young storm: clusters of a few puffs, growing and fading
    tCells += dt * 0.012 * g.cumulusK * (1 - smooth(7, 10, g.towerTop)); // (the air sinking round a mature storm stops them; the few left stood beside it as lone lumps)
    while (tCells >= 1) {
      tCells -= 1;
      for (let tries = 0; tries < 6; tries++) {
        const a = rnd() * 6.283;
        const d = 7 + 19 * rnd(); // (inside the grid)
        const cx = F.up[0] + d * Math.cos(a), cy = F.up[1] + d * Math.sin(a);
        if (sampleGrid(E.precip, cx, cy) > 0.03) continue;
        // fair-weather cumulus stays out in the sunny inflow: not under the storm's base or its
        // anvil (the outflow and the anvil's shade suppress them there)
        if (g.towerTop > 9 && (d < 12 || (cx - F.up[0]) * shear[0] + (cy - F.up[1]) * shear[1] > 4)) continue;
        const size = 0.5 + 0.9 * rnd() * rnd();
        const life = 700 + 900 * rnd();
        const m = 4 + Math.floor(5 * rnd());
        for (let j = 0; j < m; j++) {
          const i = P.add(CU, cx + (rnd() - 0.5) * 1.6 * size, cy + (rnd() - 0.5) * 1.6 * size, base + size * (0.3 + 0.9 * rnd() * rnd()), size * (0.45 + 0.35 * rnd()), rnd);
          if (i < 0) break;
          P.life[i] = life;
          P.squash[i] = 0.8;
        }
        break;
      }
    }

    // ---- motion ----
    for (let i = 0; i < P.n; i++) {
      const kd = P.kind[i]!;
      P.age[i]! += dt;
      let h = P.h[i]!;
      if (h < dryTop && kd !== ANVIL && kd !== CU && P.dieT[i]! <= 0) P.die(i, 150 + 200 * (P.yaw[i]! / 6.283));
      else if (h < dryTop && kd === GLAC && P.dieT[i]! > 350) P.dieT[i] = P.dieDur[i] = 350; // (already fading, but slowly)
      let rMax = P.f[i]!;
      let grow = 40;
      if (kd === TOWER && P.aux[i] === NECK) {
        const wx = tor.x * 0.4, wy = tor.y * 0.4, R = towerR(F, h), ax = axisAt(F, h);
        const dx = wx - ax[0], dy = wy - ax[1], dl = Math.hypot(dx, dy) || 1, lean = smooth(base + 0.5, base + 3.2, h);
        const to = Math.min(0.5 * R, dl); // the tower's rear half, on the wall cloud's side
        const cx = wx + (ax[0] + (dx / dl) * to - wx) * lean, cy = wy + (ax[1] + (dy / dl) * to - wy) * lean;
        const rr = Math.min(1.8, Math.max(1, 0.58 * R)) * P.cr[i]!;
        P.cphi[i]! += (lowSpin(Math.max(rr, 0.2), wallK, tor.v, tor.rk) * (1 - lean) + (mesoV(g.spin, rr + 0.6, h, base) / 1500) * lean) * dt;
        P.x[i] = cx + rr * Math.cos(P.cphi[i]!);
        P.y[i] = cy + rr * Math.sin(P.cphi[i]!);
        h += F.W * P.s[i]! * (0.3 + 0.25 * lean) * k;
        rMax *= 0.55;
        if (h > P.top[i]! || wallK < 0.05) P.die(i, 70);
      } else if (kd === TOWER) {
        const top = Math.max(P.top[i]!, base + 0.4);
        const hn = (h - base) / (top - base);
        const cr = P.cr[i]!;
        if (P.dieT[i]! <= 0) {
          const w = F.W * P.s[i]! * Math.sqrt(Math.max(0, 1 - hn * hn)) * (0.55 + 0.45 * (1 - cr * cr)) * (0.45 + 0.55 * smooth(0, 1.5, h - base));
          h += (w + 0.4) * k;
          if (hn > 0.95) {
            // detrains at the top: spreads out as anvil once the top is at the tropopause, else evaporates
            const isAnvil = F.top > 10.4 && P.top[i]! <= F.top + 0.1 && rnd() < 0.4;
            if (isAnvil) {
              P.kind[i] = ANVIL;
              P.q[i] = P.r[i]!; // grows from the size it had, no jump
              P.th[i] = (rnd() - 0.5) * 0.6; // a small spread of heights from the start
              P.s[i] = (rnd() - 0.5) * 20; // crosswind spreading, m/s
              P.age[i] = 0;
              P.life[i] = 1e9;
              P.squash[i] = 0.45;
              P.f[i] = 3.0 + 2.2 * rnd();
              continue;
            }
            P.die(i, 50 + 90 * rnd());
          }
          // a weakening updraft: the tower stalls and glaciates, fading gradually
          // a weakening updraft: its cloud stops rising and glaciates (soft and fibrous), spreading
          // and thinning where it is over 10-25 min (dying one parcel at a time left puffballs)
          if (g.updraft < 0.6 && g.min > 60 && rnd() < (0.6 - g.updraft) * 0.006 * dt) {
            P.kind[i] = GLAC;
            P.die(i, 600 + 900 * rnd());
            continue;
          }
        }
        const R = towerR(F, h);
        const foot = 1 - smooth(0.2, 3, h - base); // the tower's foot is full (its thermals were clumps with sky between them low down)
        const lr = R * P.tr[i]! * (1 + 0.45 * foot) * P.q[i]!;
        const ox = R * cr * Math.cos(P.cphi[i]!) + lr * Math.cos(P.th[i]!);
        const oy = R * cr * Math.sin(P.cphi[i]!) + lr * Math.sin(P.th[i]!);
        const rr = Math.hypot(ox, oy);
        const dth = (mesoV(g.spin, rr, h, base) / Math.max(rr * 1000, 300)) * dt;
        P.cphi[i]! += dth;
        P.th[i]! += dth;
        const ax = axisAt(F, h);
        P.x[i] = ax[0] + R * cr * Math.cos(P.cphi[i]!) + lr * Math.cos(P.th[i]!);
        P.y[i] = ax[1] + R * cr * Math.sin(P.cphi[i]!) + lr * Math.sin(P.th[i]!);
        rMax *= (0.55 + 0.09 * (h - base) + 0.2 * foot * smooth(0.5, 1, F.towerK)) * Math.sqrt(F.towerK);
        P.squash[i]! += (1 - P.squash[i]!) * Math.min(1, dt / 60); // inflow parcels round out as they rise
        P.op[i]! += (1 - P.op[i]!) * Math.min(1, dt / 90); // and thicken
      } else if (kd === ANVIL) {
        // carried downshear by the upper winds, spreading out from the tower top (an upshear lip)
        const dx = P.x[i]! - topAx[0], dy = P.y[i]! - topAx[1];
        const d = Math.hypot(dx, dy) || 1;
        const vr = 18 * Math.exp(-d / 10) * (0.3 + 0.7 * g.updraft);
        const cw = P.s[i]! * (1 - Math.exp(-P.age[i]! / 300)); // spreading across the shear
        // storm-relative wind at the anvil level: ~28 m/s downshear; once the storm dies the orphaned
        // anvil lingers over it, drifting off slowly instead of leaving within half an hour
        const ua = 28 * (1 - 0.65 * g.decay);
        P.x[i]! += (shear[0] * ua + (dx / d) * vr - shear[1] * cw) * k;
        P.y[i]! += (shear[1] * ua + (dy / d) * vr + shear[0] * cw) * k;
        const along = dx * shear[0] + dy * shear[1];
        // it thins downwind toward a knife edge: the spread of heights narrows with distance
        // (a wedge: centred lower by the tower, where it is thick, and close under the flat top downwind,
        // so its underside rises with distance as it thins)
        const hEL = Math.min(F.top, 12) - 0.35 - 0.6 * Math.exp(-Math.max(along, 0) / 15) + P.th[i]! * Math.exp(-Math.max(along, 0) / 30);
        h += (hEL - h) * Math.min(1, dt / 150);
        // a flat top at the tropopause: no parcel pokes above it (the overshoot is updraft, not anvil)
        h = Math.min(h, Math.min(F.top, 12) + 0.1 - P.r[i]! * P.squash[i]!);
        P.op[i] = 1 - 0.85 * smooth(25, 85, along);
        if (along > 70 + 20 * (P.yaw[i]! / 6.283) + 40 * g.decay) P.die(i, 400 + 600 * g.decay);
        rMax = (P.q[i]! + (P.f[i]! - P.q[i]!) * (1 - Math.exp(-P.age[i]! / 500))) * (1 + 0.5 * smooth(0, 60, along)); // fanning out downwind
        grow = 1e-6;
        // thin, thinning downwind: ~2-3 km thick by the tower, under 1 km far downwind (it was a
        // uniform 5 km pipe)
        P.squash[i] = 0.09 + 0.25 * Math.exp(-Math.max(along, 0) / 12);
      } else if (kd === GLAC) {
        // drifting slowly downshear with the mid/upper winds, spreading as it fades
        P.x[i]! += shear[0] * (3 + 1.2 * h) * k;
        P.y[i]! += shear[1] * (3 + 1.2 * h) * k;
        P.f[i]! *= 1 + dt / 1500;
        P.squash[i]! += (0.6 - P.squash[i]!) * Math.min(1, dt / 600);
        rMax *= (0.55 + 0.09 * (h - base)) * Math.sqrt(F.towerK);
        grow = 1e-6;
      } else if (kd === INFLOW) {
        // along its band toward the updraft at ~12 m/s, rising a little; it joins the updraft at its base
        const sp = 12 * k;
        let px: number, py: number;
        if (P.aux[i] === 0) {
          P.s[i]! += sp;
          const L = polyLen(sk.inflow);
          if (P.s[i]! >= L) [px, py] = inflowToUpdraft(P, i, F, sk.inflow[sk.inflow.length - 1]!, sp);
          else [px, py] = polyAt(sk.inflow, P.s[i]!, P.q[i]!);
        } else {
          const b = sk.bands[P.aux[i]! - 1]!;
          P.s[i]! -= sp;
          if (P.s[i]! <= 0) [px, py] = inflowToUpdraft(P, i, F, bandPoint(sk.updraft, b, 0), sp);
          else {
            const p0 = bandPoint(sk.updraft, b, P.s[i]!);
            const p1 = bandPoint(sk.updraft, b, P.s[i]! + 0.5);
            const tx = p1[0] - p0[0], ty = p1[1] - p0[1], tl = Math.hypot(tx, ty) || 1;
            px = p0[0] - (ty / tl) * P.q[i]!;
            py = p0[1] + (tx / tl) * P.q[i]!;
          }
        }
        P.x[i] = px;
        P.y[i] = py;
        // it stays at the base until it nears the updraft, then is drawn up into it
        const du = Math.hypot(px - F.up[0], py - F.up[1]);
        // the S/SE bands merge into the base as they near it (pale fragments in front of it read as holes)
        if (P.aux[i]! > 0) P.op[i] = Math.min(P.op[i]!, 0.45 * smooth(4, 9, du));
        // the beaver tail fades into the updraft at its western end instead of ending in a round tip
        else P.op[i] = Math.min(P.op[i]!, 0.65 * smooth(1.5, 4.5, du));
        h += 2.5 * smooth(6, 2.5, du) * k;
        if (P.kind[i] === TOWER) continue;
        if (g.inflowK < 0.3 && rnd() < 0.004 * dt) P.die(i, 120);
      } else if (kd === FFC) {
        // (slowly: the echo it sits over is fixed in the storm's frame)
        P.x[i]! += shear[0] * 1.5 * k;
        P.y[i]! += shear[1] * 1.5 * k;
        grow = 150;
        if (P.age[i]! > P.life[i]!) P.die(i, 200);
      } else if (kd === BASE) {
        const dx = P.x[i]!, dy = P.y[i]!;
        const r = Math.hypot(dx, dy) || 1;
        const om = (9 * g.spin * (r < 2.5 ? r / 2.5 : 2.5 / r)) / (r * 1000);
        const c = Math.cos(om * dt), s = Math.sin(om * dt);
        P.x[i] = dx * c - dy * s;
        P.y[i] = dx * s + dy * c;
        grow = 120;
        if (P.age[i]! > P.life[i]!) P.die(i, 150);
      } else if (kd === WALL) {
        // turning with the low-level mesocyclone round the wall cloud's centre, rising into the base
        const [wx, wy] = [tor.x * 0.4, tor.y * 0.4];
        const dx = P.x[i]! - wx, dy = P.y[i]! - wy;
        const r = Math.hypot(dx, dy) || 1;
        const om = lowSpin(r, wallK, tor.v, tor.rk);
        const c = Math.cos(om * dt), s = Math.sin(om * dt);
        let nx = dx * c - dy * s, ny = dx * s + dy * c;
        if (P.aux[i] === 1) {
          // scud: drawn in and up into the wall cloud
          const vin = r > 0.35 + tor.rk * formed ? 7 : 0;
          nx -= (nx / r) * vin * k;
          ny -= (ny / r) * vin * k;
          h += 3.5 * k;
          P.yaw[i] = Math.atan2(nx, -ny); // drawn out along its path
          P.top[i] = Math.max(0, P.top[i]! - (r < 0.9 ? 4 : 1) * 0.001 * dt); // lifted as it nears the middle
        } else if (P.aux[i] === COLLAR) h += (P.age[i]! > 60 ? 3 : 0) * k;
        else h += 1.2 * k;
        P.x[i] = wx + nx;
        P.y[i] = wy + ny;
        rMax *= P.aux[i] === SCUD ? 0.3 : P.aux[i] === COLLAR ? 0.7 : 0.85;
        grow = 25;
        // absorbed once it has risen into the base (its top well inside it)
        if (h > base + 0.3 || wallK < 0.05) P.die(i, 30);
        if (P.aux[i] === COLLAR && P.age[i]! > 150) P.die(i, 50);
        if (P.aux[i] === SCUD && (P.age[i]! > 230 || sampleGrid(E.slot, P.x[i]!, P.y[i]!) > 0.08 || (P.x[i]! < wx - 0.9 && P.y[i]! < wy))) P.die(i, 45); // the dry rear-flank air evaporates it
      } else if (kd === TAIL) {
        const [wx, wy, wr] = sk.wall;
        const dx = wx - P.x[i]!, dy = wy - P.y[i]!;
        const d = Math.hypot(dx, dy) || 1;
        P.x[i]! += (dx / d) * 7 * k;
        P.y[i]! += (dy / d) * 7 * k;
        h += 0.5 * k;
        rMax *= 0.55;
        if (d < wr * 0.8 || wallK < 0.05) P.die(i, 30);
      } else if (kd === FLANK) {
        // the dry air wrapping round the tornado clears the low line where it passes (its small pieces hung there as pale eggs)
        if (P.aux[i] === 1 && P.dieT[i]! <= 0 && Math.hypot(P.x[i]! - tor.x, P.y[i]! - tor.y) < 2.1 && wallK > 0.3) P.die(i, 40);
        const top = P.top[i]!;
        const hn = (h - base) / Math.max(top - base, 0.3);
        if (P.aux[i] === 1) {
          if (P.age[i]! > P.life[i]! || E.flank < 0.02) P.die(i, 120);
          grow = 120;
        } else if (P.dieT[i]! <= 0) {
          h += (11 * Math.sqrt(Math.max(0, 1 - hn * hn)) + 0.4) * k;
          if (hn > 0.93 || E.flank < 0.02) P.die(i, 50 + 80 * rnd());
        }
        // drifting in toward the main updraft
        const dx = F.up[0] - P.x[i]!, dy = F.up[1] - P.y[i]!;
        const d = Math.hypot(dx, dy) || 1;
        P.x[i]! += (dx / d) * 3 * k;
        P.y[i]! += (dy / d) * 3 * k;
        // a tower tapers upward to a rounded top (growing with height it mushroomed into overhangs)
        rMax *= P.aux[i] === 1 ? 0.5 * P.q[i]! : 0.62 * P.q[i]! * (1 - 0.35 * smooth(0.5, 1, hn));
      } else if (kd === CU) {
        P.x[i]! += -4 * k;
        P.y[i]! += 2 * k;
        h += 0.25 * k;
        grow = 240;
        if (P.age[i]! > P.life[i]!) P.die(i, 240);
      }
      P.h[i] = h;
      // the RFD's clear slot: warm, dry, descending air evaporates low cloud that drifts into it
      // (only the low cloud: the base, the inflow and tail cloud, the rain cloud's lowest part. Cut
      // through the storm's body up to 2 km it left round holes framed by cloud.)
      if ((kd === BASE || kd === INFLOW || kd === TAIL || kd === FFC) && h < base + 0.7 && P.dieT[i]! <= 0 && sampleGrid(E.slot, P.x[i]!, P.y[i]!) > 0.3) P.die(i, 40);
      // precipitation-laden cloud is darker
      if (kd === TOWER || kd === FLANK) P.tint[i] = 0.55 * Math.min(1, sampleGrid(E.precip, P.x[i]!, P.y[i]!)) * (1 - smooth(4, 8, h));
      // size: grows from nothing as it condenses and shrinks to nothing as it evaporates (no pop-in)
      let env = Math.min(1, P.age[i]! / grow);
      if (P.dieT[i]! > 0) {
        P.dieT[i]! -= dt;
        if (P.dieT[i]! <= 0) {
          P.remove(i);
          i--;
          continue;
        }
        env *= P.dieT[i]! / P.dieDur[i]!;
      }
      P.r[i] = rMax * Math.sqrt(env);
      P.rm[i] = rMax;
      P.env[i] = env;
      // A cloud's underside is where its air condenses: the wall cloud's at the lowering (scud a
      // little below), the tail cloud's part way down, everything else at the base. A puff's centre
      // sits above that by its own lower half (its lumps reach ~1.05 of its radius), so no puff
      // hangs below the level it formed at (the wall cloud used to reach the ground).
      let floor = base - 0.05;
      if (kd === WALL) {
        // lopsided: it hangs lowest on the side toward the rain core (where the rain-cooled air it
        // forms from comes in), and rises toward the far side
        const [wx, wy, wr] = sk.wall;
        const cdx = sk.core[0] - wx, cdy = sk.core[1] - wy, cl = Math.hypot(cdx, cdy) || 1;
        const tw = Math.max(-1, Math.min(1, ((P.x[i]! - wx) * cdx + (P.y[i]! - wy) * cdy) / (cl * wr)));
        floor = base - E.wallLower * (0.9 + 0.12 * tw) - (P.aux[i] === SCUD || P.aux[i] === COLLAR ? P.top[i]! : 0); // a nearly level bottom
      }
      else if (kd === TAIL) floor = base - 0.3 * E.wallLower - 0.05; // (lower, it made the base look like a slope into the wall cloud)
      else if (kd === FFC) floor = P.top[i]!;
      const lo = floor + P.r[i]! * P.squash[i]! * 1.05;
      if (P.h[i]! < lo) P.h[i] = lo;
    }
  }

  function polyLen(pts: [number, number][]): number {
    let L = 0;
    for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    return L;
  }
  function polyAt(pts: [number, number][], s: number, off: number): [number, number] {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!, b = pts[i]!;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (s <= l || i === pts.length - 1) {
        const t = Math.min(1, s / l);
        const tx = (b[0] - a[0]) / l, ty = (b[1] - a[1]) / l;
        // the beaver tail tapers toward its far end (broadest where it joins the storm)
        const w = off * (0.35 + 0.65 * (i / (pts.length - 1)));
        return [a[0] + (b[0] - a[0]) * t - ty * w, a[1] + (b[1] - a[1]) * t + tx * w];
      }
      s -= l;
    }
    return pts[pts.length - 1]!;
  }
  /** Past the end of its band: straight in to the updraft base; joining the updraft there. */
  function inflowToUpdraft(p: Parcels, i: number, F: Frame, from: [number, number], sp: number): [number, number] {
    const ax = axisAt(F, p.h[i]!);
    const x = p.age[i]! < 1 ? from[0] : p.x[i]!, y = p.age[i]! < 1 ? from[1] : p.y[i]!;
    const dx = ax[0] - x, dy = ax[1] - y;
    const d = Math.hypot(dx, dy) || 1;
    if (d < towerR(F, p.h[i]!) * 1.05) {
      p.kind[i] = TOWER;
      // keep its size: the tower's radius for this parcel is f x (0.42 + ...) x sqrt(towerK)
      p.f[i] = Math.min(1.6, p.r[i]! / Math.max(0.05, (0.55 + 0.09 * (p.h[i]! - F.base)) * Math.sqrt(F.towerK)));
      p.cr[i] = Math.min(0.9, d / towerR(F, p.h[i]!));
      p.cphi[i] = Math.atan2(y - ax[1], x - ax[0]);
      p.tr[i] = 0.3;
      p.q[i] = 0.3 * rnd();
      p.th[i] = rnd() * 6.283;
      p.s[i] = 0.9 + 0.2 * rnd();
      p.top[i] = F.top - 0.5 * rnd();
      return [x, y];
    }
    return [x + (dx / d) * sp, y + (dy / d) * sp];
  }

  // ---------------- the parcels' buffers ----------------
  const dyn = (n: number) => new THREE.InstancedBufferAttribute(new Float32Array(CAP * n), n).setUsage(THREE.DynamicDrawUsage);
  const aPos = dyn(4), aShape = dyn(3), aTint = dyn(3);
  let drawn = 0;

  /** Fill the per-parcel buffers, for splatting into the volume's grids. */
  const NB = 48, nbr = new Float32Array(NB * NB * 16);
  const cell = (x: number, y: number, h: number): number => {
    const a = Math.floor((x + 24) / 1), b = Math.floor((y + 24) / 1), c = Math.floor(h / 1);
    return a < 0 || b < 0 || c < 0 || a >= NB || b >= NB || c >= 16 ? -1 : (c * NB + b) * NB + a;
  };
  /** 0..1: how much a small updraft piece is part of a cloud and not a loose ball in clear air. */
  // (the counts of the 27 cells round each cell, added up once every 8 frames; read between the cells, so nothing jumps)
  const sum3 = new Float32Array(nbr.length), tmp3 = new Float32Array(nbr.length);
  let nbrAge = 0;
  const box = (from: Float32Array, to: Float32Array, step: number, size: number): void => {
    for (let k = 0; k < from.length; k++) {
      const at = Math.floor(k / step) % size;
      to[k] = from[k]! + (at > 0 ? from[k - step]! : 0) + (at < size - 1 ? from[k + step]! : 0);
    }
  };
  const countNear = (): void => {
    if (nbrAge++ % 8 !== 0) return;
    nbr.fill(0);
    for (let i = 0; i < P.n; i++) {
      const k = P.kind[i] === TOWER || P.kind[i] === FLANK || P.kind[i] === WALL ? cell(P.x[i]!, P.y[i]!, P.h[i]!) : -1;
      if (k >= 0) nbr[k]! += P.op[i]! * P.env[i]!;
    }
    box(nbr, sum3, 1, NB);
    box(sum3, tmp3, NB, NB);
    box(tmp3, sum3, NB * NB, 16);
  };
  const company = (i: number): number => {
    const a = P.x[i]! + 23.5, b = P.y[i]! + 23.5, c = Math.max(P.h[i]! - 0.5, 0);
    const a0 = Math.floor(a), b0 = Math.floor(b), c0 = Math.floor(c);
    if (a0 < 0 || b0 < 0 || a0 >= NB - 1 || b0 >= NB - 1 || c0 >= 15) return 0;
    const u = a - a0, v = b - b0, w = c - c0, k = (c0 * NB + b0) * NB + a0;
    const at = (q: number): number => (sum3[q]! * (1 - u) + sum3[q + 1]! * u) * (1 - v) + (sum3[q + NB]! * (1 - u) + sum3[q + NB + 1]! * u) * v;
    return smooth(5, 16, at(k) * (1 - w) + at(k + NB * NB) * w);
  };
  function draw(): void {
    countNear();
    const pa = aPos.array as Float32Array, sa = aShape.array as Float32Array, ta = aTint.array as Float32Array;
    let n = 0;
    for (let i = 0; i < P.n; i++) {
      if (P.r[i]! < 0.02 || !((debugKinds.mask >> P.kind[i]!) & 1)) continue;
      pa[4 * n] = P.x[i]!;
      pa[4 * n + 1] = P.h[i]!;
      pa[4 * n + 2] = -P.y[i]!;
      // splatted, a parcel fades by its opacity at full size: shrinking it left bright specks of cloud
      pa[4 * n + 3] = P.rm[i]!;
      const kd = P.kind[i], scud = kd === WALL && P.aux[i] === SCUD;
      sa[3 * n] = P.squash[i]! * (scud ? 0.62 : 1); // (torn scraps, not lenses)
      // the anvil's parcels are drawn out 3:1 along the wind (round ones showed their spacing as
      // round dark pockets under it); z is the stretch along the yaw axis
      // (eased in over ~10 min after a parcel becomes anvil, and its texture with it: switched in one
      // frame, every detraining lobe popped into a smooth smear, dozens a second)
      const anv = P.kind[i] === ANVIL;
      const ease = anv ? smooth(0, 600, P.age[i]!) : 0;
      sa[3 * n + 1] = anv ? shearYaw : P.yaw[i]!;
      sa[3 * n + 2] = scud ? 1.5 : 1 + 2 * ease;
      ta[3 * n] = P.tint[i]!;
      // laminar: the smooth kinds, except the inflow bands from the S/SE (ragged low cloud lines;
      // smooth, they read as bright flat lenses). The beaver tail stays smooth.
      // (how smooth: the anvil fully; the base, beaver tail and rain cloud partly, so their outlines
      // stay ragged instead of reading as smooth saucers and tubes)
      let lamK = LAMINAR[P.kind[i]!]! * (P.kind[i] === INFLOW && P.aux[i]! > 0 ? 0 : 1);
      if (anv) lamK *= ease;
      // glaciating cloud softens gradually too (over its first ~5 min)
      if (P.kind[i] === GLAC) lamK *= smooth(0, 300, P.dieDur[i]! - P.dieT[i]!);
      // (an LP's tower was made laminar here for its smooth, striated look: its thermals' parcels then
      // read as a stack of separate flat discs once the mesocyclone strengthened; the striation is
      // left to the shading, shaders.ts)
      ta[3 * n + 1] = lamK;
      // (a loose piece in clear air is faint: a torn scrap least so, and the flanking line's low cloud somewhat)
      const near = scud ? 0.55 + 0.4 * Math.min(1, company(i)) : kd === TOWER ? company(i) : kd === FLANK && P.aux[i] === 1 ? 0.2 + 0.8 * Math.min(1, 1.6 * company(i)) : 1;
      ta[3 * n + 2] = P.op[i]! * P.env[i]! * near;
      n++;
    }
    drawn = n;
    for (const [a, w] of [[aPos, 4], [aShape, 3], [aTint, 3]] as const) {
      a.needsUpdate = true;
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * w);
    }
  }

  // ---- splat the parcels into 3D density grids for the volume renderer ----
  // Each parcel adds a smooth ellipsoid, (1 - Q^2)^2 x its opacity, to every layer it crosses:
  // one instanced quad per parcel per layer, additively blended.
  const quad = new THREE.PlaneGeometry(2, 2);
  const splatGeo = new THREE.InstancedBufferGeometry();
  splatGeo.index = quad.index;
  splatGeo.setAttribute("position", quad.attributes.position!);
  splatGeo.setAttribute("aPos", aPos);
  splatGeo.setAttribute("aShape", aShape);
  splatGeo.setAttribute("aTint", aTint);
  const splatMat = new THREE.ShaderMaterial({
    uniforms: { uLayerH: { value: 0 }, uEN: { value: new THREE.Vector4() }, uTexel: { value: 0.5 } },
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendEquation: THREE.AddEquation,
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 aPos;   // x, h, -y (km), radius (km)
      attribute vec3 aShape; // squash, yaw (rad), stretch along the yaw axis
      attribute vec3 aTint;  // ..., opacity
      uniform float uLayerH, uTexel;
      uniform vec4 uEN;      // grid: east, north origin, east, north size (km)
      varying vec2 vQ;
      varying float vDh2, vW, vLam;
      void main() {
        vLam = aTint.y;
        float r = aPos.w, rv = max(r * aShape.x, 1e-3);
        float dh = (uLayerH - aPos.y) / rv;
        if (abs(dh) >= 1.0 || r < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        float rc = r * sqrt(1.0 - dh * dh);
        // at least a texel across, so small parcels still land (their weight scaled to match)
        float rd = max(rc, uTexel);
        vec2 o = position.xy * rd;
      o.x *= max(aShape.z, 1.0); // stretched along its yaw axis (the anvil, along the wind)
      float cy = cos(aShape.y), sy = sin(aShape.y);
      vec2 en = vec2(aPos.x, -aPos.z) + vec2(cy * o.x - sy * o.y, sy * o.x + cy * o.y);
        gl_Position = vec4((en - uEN.xy) / uEN.zw * 2.0 - 1.0, 0.0, 1.0);
        vQ = position.xy * rd / rc;
        vDh2 = dh * dh;
        vW = aTint.z * min(1.0, (rc * rc) / (rd * rd) * 2.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vQ;
      varying float vDh2, vW, vLam;
      void main() {
        float q2 = min(dot(vQ, vQ), 1.0);
        float Q2 = vDh2 + q2 * (1.0 - vDh2);
        if (Q2 >= 1.0) discard;
        float v = 1.0 - Q2;
        // r: cover; g: the part of it that is laminar cloud (base, beaver tail, rain cloud, anvil)
        gl_FragColor = vec4(vW * v * v, vW * v * v * vLam, 0.0, 1.0);
      }
    `,
  });
  const splatMesh = new THREE.Mesh(splatGeo, splatMat);
  splatMesh.frustumCulled = false;
  const splatScene = new THREE.Scene();
  splatScene.add(splatMesh);
  const splatCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const clearSave = new THREE.Color();
  /** Splat the parcels (after draw()) into rt: grid origin/size en (km), layer heights; layer `l` only. */
  function splat(
    renderer: THREE.WebGLRenderer,
    render: (s: THREE.Object3D, c: THREE.Camera) => void,
    rt: THREE.WebGL3DRenderTarget,
    en: [number, number, number, number],
    layerH: (l: number) => number,
    l: number,
  ): void {
    splatGeo.instanceCount = drawn;
    (splatMat.uniforms.uEN!.value as THREE.Vector4).set(...en);
    splatMat.uniforms.uTexel!.value = (0.5 * en[2]) / rt.width;
    renderer.getClearColor(clearSave);
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    splatMat.uniforms.uLayerH!.value = layerH(l);
    renderer.setRenderTarget(rt, l);
    renderer.clear();
    render(splatScene, splatCam);
    renderer.setClearColor(clearSave, alpha);
  }

  return {
    splat,
    /** Add the drawn parcels' splat extents to per-layer rectangles (Spec 11 v1.5, STORM-17):
     *  call after draw(), with the splat's grid, layer heights and texel (km). */
    footprint(r: Int32Array, g: GridLayout, nl: number, layerH: (l: number) => number, texel: number): void {
      addParcels(r, g, nl, layerH, texel, aPos.array as Float32Array, aShape.array as Float32Array, drawn);
    },
    /** Advance the storm by dt storm-seconds (sub-stepped). */
    step(dt: number, E: CloudEnv): void {
      const n = Math.max(1, Math.ceil(dt / 3));
      for (let i = 0; i < n; i++) step(dt / n, E);
    },
    draw,
    /** Start over (seeded): the caller then warms the storm up to the time it's showing. */
    reset(seed = 1): void {
      P.n = 0;
      acc.fill(0);
      sites.length = 0;
      accF = 0;
      tCells = 0;
      rnd = mulberry32(seed);
      rnd2 = mulberry32(seed + 76);
    },
    count: () => P.n,
    /** The parcels (read-only views): kind (TOWER 0 … GLAC 9) and position (storm frame, km). */
    parcels: () => ({ n: P.n, kind: P.kind.subarray(0, P.n), x: P.x.subarray(0, P.n), y: P.y.subarray(0, P.n), h: P.h.subarray(0, P.n), r: P.rm.subarray(0, P.n), op: P.op.subarray(0, P.n), env: P.env.subarray(0, P.n), aux: P.aux.subarray(0, P.n), age: P.age.subarray(0, P.n), squash: P.squash.subarray(0, P.n) }),
    info: () => {
      const byKind = new Array(10).fill(0);
      for (let i = 0; i < P.n; i++) byKind[P.kind[i]!]++;
      const [tower, anvil, inflow, ffc, wall, flank, base, cu, tail, glac] = byKind;
      return { parcels: P.n, tower, anvil, inflow, ffc, wall, flank, base, cu, tail, glac, drawn };
    },
  };
}
