/**
 * Detail level 2 components outside the main frame (Spec 14): the masonry chimney, the front
 * porch, gutters and downspouts, the AC condenser and the backyard fence. Members with real
 * sizes and masses, joined by connections with mean ultimate capacities, as Spec 09's are.
 */
import { LAYOUT } from "../../config/buildings";
import { CHIMNEY, CONDENSER, CONNECTION, FENCE, FLOOR_PLAN, GUTTER, LUMBER, PORCH, REST, SHEET, SIDING, SLAB_TOP, STRUCT_CLASS, VENEER } from "../../config/structure";
import { panelCenter } from "../damage/layout";
import type { Building } from "../damage/types";
import type { Vec3 } from "../math/vec";
import { lotOf, type HouseFeatures } from "./features";
import type { Member, MemberKind, Q, Shape } from "./framing";

const GRAVITY = 9.81;
const ident: Q = [0, 0, 0, 1];
const up: Vec3 = { x: 0, y: 1, z: 0 };
const zero: Vec3 = { x: 0, y: 0, z: 0 };
const yawQ = (a: number): Q => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
const pitchQ = (a: number): Q => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];

/** Depth of the wall cladding outside the sheathing (m): vinyl siding, or the veneer's air space
 *  and wythe. */
export function claddingDepth(f: Pick<HouseFeatures, "veneer">): number {
  return f.veneer ? VENEER.gap + VENEER.thickness : SIDING.thickness;
}

/** Outer face of the cladding from the wall's centre line (m). */
export function wallFace(f: Pick<HouseFeatures, "veneer">): number {
  return LUMBER.stud[1] / 2 + SHEET.thickness + claddingDepth(f);
}

/**
 * Where the chimney stands (Spec 14): through the ridge in the living room, centred in a gap
 * between two trusses or rafters (2 in. clearance to the framing), at least 0.6 m from interior
 * walls. Null if no gap fits.
 */
export function chimneyPlace(b: Pick<Building, "width" | "depth" | "hasGarage">, rafterXs: readonly number[]): { x: number } | null {
  const W = b.width;
  const nx = Math.max(2, Math.round(W / LAYOUT.panelTarget));
  const xg = b.hasGarage ? -W / 2 + W / nx : -W / 2;
  const xw = -W / 2 + FLOOR_PLAN.wingStartShare * W;
  const need = CHIMNEY.size[0] + 2 * 0.05 + LUMBER.rafter[0];
  const gaps: number[] = [];
  for (let k = 0; k + 1 < rafterXs.length; k++) {
    const a = rafterXs[k]!;
    const c = rafterXs[k + 1]!;
    const m = (a + c) / 2;
    if (c - a >= need - 1e-9 && m - CHIMNEY.size[0] / 2 > xg + 0.6 && m + CHIMNEY.size[0] / 2 < xw - 0.6) gaps.push(m);
  }
  if (!gaps.length) return null;
  return { x: gaps[Math.floor(gaps.length / 2)]! };
}

type Add = (m: Omit<Member, "id" | "collision"> & { collision?: Shape[] }) => number;
type Connect = (from: number, to: number, capacity: number, axis: Vec3, label: string) => void;

export interface Level2Context {
  b: Building;
  features: HouseFeatures;
  cls: (typeof STRUCT_CLASS)[keyof typeof STRUCT_CLASS];
  add: Add;
  connect: Connect;
  /** Connection id → its own lognormal β (0 = none) instead of the workmanship scatter. */
  ownScatter: Map<number, number>;
  /** Connections so far (the next one's id). */
  conCount: () => number;
  frameOf: readonly number[];
  rafterOf: readonly number[];
  fasciaOf: readonly number[];
  /** Every member so far (to find what a part fastens to). */
  members: readonly Member[];
  chim: { x: number } | null;
  geo: { H: number; oh: number; halfRun: number; pitch: number; eaveY: number; ridgeY: number; heel: number; clad: number };
}

const box = (size: [number, number, number], pos: Vec3 = zero, q: Q = ident): Shape => ({ size, pos, q });
const vol = (s: Shape) => s.size[0] * s.size[1] * s.size[2];

export function addLevel2Extras(ctx: Level2Context): void {
  const { features } = ctx;
  // Each adds its connections in turn; the count of connections so far ties a capacity to its
  // own dispersion.
  if (ctx.chim) addChimney(ctx);
  if (features.porch) addPorch(ctx);
  if (features.gutters) addGutters(ctx);
  if (features.condenser) addCondenser(ctx);
  if (features.fence) addFence(ctx);
}


/**
 * Masonry chimney (Spec 14): the stack inside the house from the hearth on the slab to the
 * ridge (sheltered, braced by the roof framing), and the courses above the roof, each a
 * cantilever from the joint below in unreinforced masonry flexure. A joint's capacity is its
 * cracking moment (flexural tension plus the dead load's compression, over the hollow section's
 * weaker modulus) over the height of the wind's resultant on everything above it.
 */
function addChimney(ctx: Level2Context): void {
  const { b, add, connect, chim, geo } = ctx;
  const C = CHIMNEY;
  const [sx, sz] = C.size;
  const x = chim!.x;
  const n = Math.max(1, Math.round(C.aboveRidge / C.course));
  const hc = C.aboveRidge / n;
  const inner = [sx - 2 * C.wall, sz - 2 * C.wall];
  const Anet = sx * sz - inner[0]! * inner[1]!;
  // Section modulus about each axis; the weaker governs (wind from any side).
  const Sx = (sz * sx ** 3 - inner[1]! * inner[0]! ** 3) / (6 * sx);
  const Sz = (sx * sz ** 3 - inner[0]! * inner[1]! ** 3) / (6 * sz);
  const S = Math.min(Sx, Sz);
  /** Lateral capacity of a bed joint with `above` metres of masonry over it: its cracking
   *  moment (flexural tension plus the dead load's compression) over the resultant's arm. */
  const jointCap = (above: number) => ((C.flexPa + (C.perM * above * GRAVITY) / Anet) * S) / (above / 2);
  // The stack: hearth to the ridge line (the roof surface at the ridge). Sheltered and braced
  // by the roof framing while the house is closed; a free cantilever from the hearth once the
  // house is opened up.
  const top = geo.ridgeY + SHEET.thickness;
  const hStack = top - SLAB_TOP;
  const stack = add({
    kind: "chimney", pos: { x, y: SLAB_TOP + hStack / 2, z: 0 }, q: ident, shapes: [box([sx, hStack, sz])],
    mass: C.perM * hStack, area: 0, normal: up, face: -1, edge: false, level: 1, color: C.color,
    exposed: { drag: C.cd, dragArea: [hStack * sz, 0, hStack * sx], whenOpen: true },
  });
  connect(stack, -1, jointCap(hStack + C.aboveRidge), up, "Chimney masonry (flexure)");
  ctx.ownScatter.set(nextId(ctx) - 1, C.flexBeta);
  let below = stack;
  for (let i = 0; i < n; i++) {
    const y0 = top + i * hc;
    const course = add({
      kind: "chimney", pos: { x, y: y0 + hc / 2, z: 0 }, q: ident, shapes: [box([sx, hc, sz])],
      mass: C.perM * hc, area: sx * hc, normal: up, face: -1, edge: false, level: 2 + i, color: C.color,
      exposed: { drag: C.cd, dragArea: [hc * sz, 0, hc * sx] },
    });
    connect(course, below, jointCap((n - i) * hc), up, "Chimney masonry (flexure)");
    ctx.ownScatter.set(nextId(ctx) - 1, C.flexBeta);
    below = course;
  }
}

/** The id the next connection will get. */
function nextId(ctx: Level2Context): number {
  return ctx.conCount();
}

/**
 * Front porch (Spec 14): a shed roof (porch rafters, sheathing and shingles on a ledger nailed
 * or lagged to the front wall) over the front door, its outer end on a doubled beam on 4×4
 * posts standing on a concrete stoop.
 */
function addPorch(ctx: Level2Context): void {
  const { b, add, connect, features, geo, cls } = ctx;
  const P = PORCH;
  const face = wallFace(features);
  const zf = -(b.depth / 2) - face; // the wall's outer face (front, −Z)
  // Centred on the front door, clear of the corners (downspouts) and the garage door.
  const nx = Math.max(2, Math.round(b.width / LAYOUT.panelTarget));
  const doorX = frontDoorX(b);
  const w = features.porch!.width;
  const d = features.porch!.depth;
  const lo = (b.hasGarage ? -b.width / 2 + b.width / nx : -b.width / 2) + 0.5;
  const hi = b.width / 2 - 0.6;
  const cx = Math.min(Math.max(doorX, lo + w / 2), hi - w / 2);
  // Roof: top at the wall just under the main roof's soffit, falling 2:12 outward.
  const soffitBottom = geo.eaveY - 0.18;
  const yTop = soffitBottom - P.soffitGap;
  const tanP = Math.tan(P.pitch);
  const over = 0.3; // past the beam
  const run = d + over;
  const slope = run / Math.cos(P.pitch);
  const [rw, rd] = P.rafter;
  // Roof member: ledger (2×8) on the wall, rafters at 0.6 m, sheathing and shingles on top.
  // Local frame: origin at the top of the ledger line on the wall face.
  const shapes: Shape[] = [];
  const ledger: [number, number, number] = [w, 0.184, 0.04];
  shapes.push(box(ledger, { x: 0, y: -0.092 - 0.01, z: -0.02 }));
  const nR = Math.max(2, Math.ceil(w / LUMBER.spacing) + 1);
  // The roof plane: y = −tanP·(dz) at distance dz out from the wall (rafters' top on it).
  const along = (dz: number) => -dz * tanP;
  for (let i = 0; i < nR; i++) {
    const xr = -w / 2 + rw / 2 + (i * (w - rw)) / (nR - 1);
    const zc = -0.04 - (run - 0.04) / 2;
    shapes.push(box([rw, rd, (run - 0.04) / Math.cos(P.pitch)], { x: xr, y: along(-zc) - rd / 2 / Math.cos(P.pitch), z: zc }, pitchQ(-P.pitch)));
  }
  // Sheathing (with shingles in the same member: the porch roof lifts as one piece).
  const sheathT = SHEET.thickness + 0.008;
  const zs = -run / 2;
  shapes.push(box([w + 0.1, sheathT, slope], { x: 0, y: along(run / 2) + sheathT / 2 / Math.cos(P.pitch), z: zs }, pitchQ(-P.pitch)));
  const lumberMass = shapes.slice(0, 1 + nR).reduce((a, s) => a + vol(s) * LUMBER.density, 0);
  const deckMass = (w + 0.1) * slope * (SHEET.thickness * SHEET.density + SHEET.shingleAreal);
  const roofPos = { x: cx, y: yTop, z: zf };
  const roof = add({
    kind: "porchRoof", pos: roofPos, q: ident, shapes, mass: lumberMass + deckMass,
    area: (w + 0.1) * slope, normal: { x: 0, y: Math.cos(P.pitch), z: -Math.sin(P.pitch) }, face: -1, edge: false, level: 3, color: b.roofColor,
    exposed: {},
  });
  // Ledger to the front wall frames it spans: 2 nails per stud (or lags at 0.4 m).
  const strong = b.cls === "strong";
  const studs = Math.max(2, Math.round(w / LUMBER.studSpacing));
  const ledgerCap = strong ? Math.max(2, Math.round(w / P.lagSpacing)) * P.lagShearN : studs * 2 * P.ledgerNailShearN;
  const frames = b.panels.map((p, i) => ({ p, i })).filter(({ p }) => p.face === 3);
  const spans = frames
    .map(({ p, i }) => {
      const c = panelCenter(b, p, 0).x;
      const ov = Math.min(c + p.len / 2, cx + w / 2) - Math.max(c - p.len / 2, cx - w / 2);
      return { frame: ctx.frameOf[i]!, ov };
    })
    .filter((s) => s.ov > 0.05);
  const total = spans.reduce((a, s) => a + s.ov, 0);
  for (const s of spans) connect(roof, s.frame, (ledgerCap * s.ov) / total, { x: 0, y: 0, z: -1 }, strong ? "Porch ledger lags" : "Porch ledger nails");
  // Beam: doubled 2×8 under the rafters at the porch depth.
  const [bw, bd] = P.beam;
  const zBeam = zf - d;
  // (Under the rafters' underside at the beam's outer edge.)
  const yBeamTop = yTop + along(d + bw / 2) - rd / Math.cos(P.pitch);
  const beam = add({
    kind: "porchBeam", pos: { x: cx, y: yBeamTop - bd / 2, z: zBeam }, q: ident, shapes: [box([w, bd, bw])],
    mass: w * bd * bw * LUMBER.density, area: 0, normal: up, face: -1, edge: false, level: 2, color: 0xe9e6df,
    exposed: { drag: 1.2, dragArea: [bd * w, 0, 0] },
  });
  // Rafters toe-nailed to the beam (as roof toe-nails), each.
  connect(roof, beam, nR * CONNECTION.rafterToWallN * cls.rafter, up, "Porch rafters to beam");
  // Posts on the stoop.
  const stoopTop = SLAB_TOP - P.stoopTop + 0.0;
  const stoopDepth = d + 0.35;
  const stoop = add({
    kind: "groundSlab", pos: { x: cx, y: stoopTop / 2, z: zf - stoopDepth / 2 - 0.005 }, q: ident, shapes: [box([w + 0.3, stoopTop, stoopDepth])],
    mass: (w + 0.3) * stoopTop * stoopDepth * 2300, area: 0, normal: up, face: -1, edge: false, level: 0.25, color: 0xbdb8ad,
  });
  connect(stoop, -1, 1e9, up, "Stoop on grade");
  ctx.ownScatter.set(nextId(ctx) - 1, 0);
  const nPosts = w > 3 ? 3 : 2;
  const ph = yBeamTop - bd - stoopTop;
  for (let i = 0; i < nPosts; i++) {
    const px = cx - w / 2 + P.post / 2 + 0.05 + (i * (w - P.post - 0.1)) / (nPosts - 1);
    const post = add({
      kind: "porchPost", pos: { x: px, y: stoopTop + ph / 2, z: zBeam }, q: ident, shapes: [box([P.post, ph, P.post])],
      mass: P.post * P.post * ph * LUMBER.density, area: 0, normal: up, face: -1, edge: false, level: 1, color: 0xe9e6df,
      exposed: { drag: 1.2, dragArea: [P.post * ph, 0, P.post * ph] },
    });
    // Post base: unanchored in the weak class (friction under the porch roof's share), a pin or
    // drift bolt, or a post base in the strong class.
    if (b.cls === "weak") {
      connect(post, stoop, REST.woodOnConcrete * (P.post * P.post * ph * LUMBER.density + 40) * GRAVITY, up, "Porch post (resting)");
      ctx.ownScatter.set(nextId(ctx) - 1, 0);
    } else connect(post, stoop, strong ? P.postBaseStrongN : P.postBaseN, up, "Porch post base");
    connect(beam, post, strong ? P.postCapN : P.postTopN, up, strong ? "Porch post cap" : "Porch beam toe-nails");
  }
}

/** Plan x of the front door (Spec 09: the panel next to the garage). */
export function frontDoorX(b: Building): number {
  const nx = Math.max(2, Math.round(b.width / LAYOUT.panelTarget));
  const doorX = -b.width / 2 + 1.5 * (b.width / nx);
  let best = -1;
  let bestD = Infinity;
  b.panels.forEach((p, i) => {
    if (p.face !== 3 || p.isGarage || (b.floor && !p.ground)) return;
    const d = Math.abs(panelCenter(b, p, 0).x - doorX);
    if (d < bestD) [best, bestD] = [i, d];
  });
  const p = b.panels[best]!;
  // Face 3's tangent is +X, so the door's offset along the panel adds to its centre.
  return panelCenter(b, p, 0).x + (p.hasWindow ? p.len / 4 : 0) * 1;
}

/**
 * Gutters (Spec 14): 5 in. K-gutter along each eave on the fascia, in 3 m lengths on hangers;
 * a downspout at each end of each eave, against the wall, with a leg under the soffit to the
 * gutter.
 */
function addGutters(ctx: Level2Context): void {
  const { b, add, connect, features, geo } = ctx;
  const G = GUTTER;
  const [gw, gh] = G.size;
  const len = b.width + 2 * geo.oh;
  const nSeg = Math.max(1, Math.round(len / G.length));
  const segL = len / nSeg;
  const face = wallFace(features);
  const gTop = geo.eaveY - 0.03;
  [-1, 1].forEach((s, k) => {
    const fascia = ctx.fasciaOf[k]!;
    const zg = s * (geo.halfRun + 0.025 + gw / 2 + 0.002);
    for (let i = 0; i < nSeg; i++) {
      const x = -len / 2 + (i + 0.5) * segL;
      const g = add({
        kind: "gutter", pos: { x, y: gTop - gh / 2, z: zg }, q: ident, shapes: [box([segL - 0.004, gh, gw])],
        mass: G.perM * segL, area: 0, normal: { x: 0, y: 0, z: s }, face: -1, edge: false, level: 4, color: G.color,
        exposed: { drag: 1.2, dragArea: [0, segL * gw, segL * gh] },
      });
      connect(g, fascia, Math.max(1, Math.round(segL / G.hangerSpacing)) * G.hangerN, { x: 0, y: 0, z: s }, "Gutter hangers");
    }
    // Downspouts at both ends of this eave.
    const [dw, dd] = G.downspout;
    const zw = s * (b.depth / 2 + face + dd / 2 + 0.01); // against the wall
    const yLeg = geo.eaveY - 0.18 - dw / 2 - 0.012;
    const gBottom = gTop - gh;
    for (const e of [-1, 1]) {
      // Right at the corner: clear of a garage door's casing next to it.
      const x = e * (b.width / 2 - 0.04);
      const hv = yLeg - dw / 2 - 0.05;
      const legZ0 = zw + (s * dd) / 2;
      const legZ1 = zg + (s * dd) / 2;
      const legLen = Math.abs(legZ1 - legZ0);
      const shapes: Shape[] = [
        box([dw, hv, dd], { x: 0, y: 0.05 + hv / 2 - yLeg, z: 0 }),
        box([dw, dw, legLen], { x: 0, y: 0, z: (legZ0 + legZ1) / 2 - zw }),
        box([dw, gBottom - (yLeg + dw / 2), dd], { x: 0, y: (gBottom + yLeg + dw / 2) / 2 - yLeg, z: zg - zw }),
      ];
      const ds = add({
        kind: "downspout", pos: { x, y: yLeg, z: zw }, q: ident, shapes,
        mass: G.downspoutPerM * (hv + legLen + 0.1), area: 0, normal: { x: 0, y: 0, z: s }, face: -1, edge: false, level: 2, color: G.color,
        exposed: { drag: 1.2, dragArea: [hv * dd, 0, hv * dw] },
      });
      // Two straps, screwed into what's behind: the brick where there's veneer (it goes with
      // the brick), else through the siding into the wall frame at this corner.
      const fi = cornerFrame(b, s > 0 ? 1 : 3, x);
      const brick = features.veneer
        ? ctx.members.find((m) => m.kind === "veneer" && m.face === (s > 0 ? 1 : 3) && Math.abs(m.pos.x - x) < 1.2 && m.shapes.some((sh) => Math.abs(m.pos.x + sh.pos.x - x) <= sh.size[0] / 2 + 1e-6))
        : undefined;
      connect(ds, brick ? brick.id : ctx.frameOf[fi]!, 2 * G.strapN, { x: 0, y: 0, z: s }, "Downspout straps");
    }
  });
}

/** The wall panel on `face` nearest plan x. */
function cornerFrame(b: Building, face: number, x: number): number {
  let best = -1;
  let bd = Infinity;
  b.panels.forEach((p, i) => {
    if (p.face !== face) return;
    const d = Math.abs(panelCenter(b, p, 0).x - x);
    if (d < bd) [best, bd] = [i, d];
  });
  return best;
}

/**
 * AC condenser (Spec 14) on its pad behind the house: resting (friction) by default, strapped in
 * the strong class.
 */
function addCondenser(ctx: Level2Context): void {
  const { b, add, connect, features } = ctx;
  const C = CONDENSER;
  const face = wallFace(features);
  const x = b.width / 2 - 1.6;
  const z = b.depth / 2 + face + C.clearance + C.pad[2] / 2;
  const pad = add({
    kind: "groundSlab", pos: { x, y: C.pad[1] / 2, z }, q: ident, shapes: [box([C.pad[0], C.pad[1], C.pad[2]])],
    mass: C.pad[0] * C.pad[1] * C.pad[2] * 2300, area: 0, normal: up, face: -1, edge: false, level: 0.25, color: 0xc9c5bc,
  });
  connect(pad, -1, 1e9, up, "Pad on grade");
  ctx.ownScatter.set(nextId(ctx) - 1, 0);
  const [cw, ch, cd] = C.size;
  const unit = add({
    kind: "condenser", pos: { x, y: C.pad[1] + ch / 2, z }, q: ident, shapes: [box([cw, ch, cd])],
    mass: C.mass, area: 0, normal: up, face: -1, edge: false, level: 1, color: C.color,
    exposed: { drag: C.cd, dragArea: [ch * cd, cw * cd, ch * cw] },
  });
  connect(unit, pad, C.friction * C.mass * GRAVITY, up, "Condenser (resting)");
  ctx.ownScatter.set(nextId(ctx) - 1, 0);
  if (b.cls === "strong") connect(unit, pad, C.strapsN, up, "Condenser straps");
}

/**
 * Backyard fence (Spec 14): one run from a gate beside the house out to the side lot line, along
 * it to the back, across the back and up the other side, and back to the house, inside the lot;
 * posts at most a bay apart, each held by its footing's moment capacity at the wind's resultant
 * height; panels between posts on their rails.
 */
function addFence(ctx: Level2Context): void {
  const { b, add, connect, features } = ctx;
  const F = FENCE;
  const lot = lotOf(b);
  const i = F.lotInset;
  const face = b.width / 2 + wallFace(features);
  const zr = b.depth / 2 - F.returnAhead;
  const xL = lot.x0 + i;
  const xR = lot.x1 - i;
  const zB = lot.z1 - i;
  // From a post on the house wall, a 1 m gate (a narrow panel on the same rails rule) to the
  // gate post, then out to the side lot line, the back, the other side and back to the house.
  const wallPost = face + 0.05 + F.post / 2;
  const path: { x: number; z: number }[] = [
    { x: -wallPost, z: zr },
    { x: -(face + F.gate), z: zr },
    { x: xL, z: zr },
    { x: xL, z: zB },
    { x: xR, z: zB },
    { x: xR, z: zr },
    { x: wallPost, z: zr },
  ];
  const H = F.height;
  // The wind's resultant on a panel sits at its mid-height; the footing's moment over that arm.
  const arm = 0.05 + (H - 0.05) / 2;
  const postN = F.postBaseNm / arm;
  const postIds: number[] = [];
  const postAt = (p: { x: number; z: number }) => {
    const id = add({
      kind: "fencePost", pos: { x: p.x, y: (H + 0.1) / 2, z: p.z }, q: ident, shapes: [box([F.post, H + 0.1, F.post])],
      mass: F.post * F.post * (H + 0.1) * 550, area: 0, normal: up, face: -1, edge: false, level: 1, color: F.color,
      exposed: { drag: 1.2, dragArea: [F.post * H, 0, F.post * H] },
    });
    connect(id, -1, postN, up, "Fence post footing");
    postIds.push(id);
    return id;
  };
  let prev = postAt(path[0]!);
  for (let k = 0; k + 1 < path.length; k++) {
    const a = path[k]!;
    const c = path[k + 1]!;
    const L = Math.hypot(c.x - a.x, c.z - a.z);
    if (L < 0.2) continue;
    const n = Math.max(1, Math.ceil(L / F.bay - 1e-9));
    const yaw = Math.atan2(-(c.z - a.z), c.x - a.x);
    const nrm: Vec3 = { x: -(c.z - a.z) / L, y: 0, z: (c.x - a.x) / L };
    for (let j = 1; j <= n; j++) {
      const p = { x: a.x + ((c.x - a.x) * j) / n, z: a.z + ((c.z - a.z) * j) / n };
      const post = postAt(p);
      const span = L / n - F.post - 0.004;
      const mid = { x: a.x + ((c.x - a.x) * (j - 0.5)) / n, z: a.z + ((c.z - a.z) * (j - 0.5)) / n };
      const ph = H - 0.05;
      const panel = add({
        kind: "fencePanel", pos: { x: mid.x, y: 0.05 + ph / 2, z: mid.z }, q: yawQ(yaw), shapes: [box([span, ph, 0.056])],
        mass: (F.panelMass * span) / (F.bay - F.post), area: span * ph, normal: nrm, face: -1, edge: false, level: 2, color: F.color,
        exposed: { freeWall: true },
      });
      for (const q of [prev, post]) connect(panel, q, F.rails * F.railEndN, zero, "Fence rails");
      prev = post;
    }
  }
}

export const LEVEL2_KINDS: readonly MemberKind[] = ["veneer", "chimney", "porchRoof", "porchBeam", "porchPost", "groundSlab", "gutter", "downspout", "condenser", "fencePost", "fencePanel"];

/** Contents kinds (Spec 14 v1.3). */
export const CONTENT_KINDS: ReadonlySet<MemberKind> = new Set<MemberKind>(["cabinet", "appliance", "furniture", "mattress", "fixture", "contentBox"]);
