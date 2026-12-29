import { DOOR, LUMBER } from "../config/structure";
/**
 * Component houses (Spec 06 v1.5, REND-08): every wall panel, pane, roof section, rafter,
 * gable, partition, slab, sill plate and anchor bolt is its own instance, shown or hidden
 * by that component's state.
 */
import * as THREE from "three";
import { IMPACT } from "../config/impacts";
import { FAR_SHAPES } from "../config/render";
import { LAYOUT, TWO_STORY } from "../config/buildings";
import { CORE_ROOM, doorPanel, faceTangent, interiorWalls, LOCAL_NORMALS, lowerWall, panelBase, panelCenter, panelHeight, sectionGeometry, townDoorX, toWorld } from "../core/damage/layout";
import type { Building } from "../core/damage/types";
import { inCells } from "./cellDraws";
import type { Simple } from "./cellDraws";
import { FarList, flatBox } from "./farShapes";
import type { Eye } from "./farShapes";
import { RunMesh } from "./runMesh";

/** DOD color bands: 1–2 yellow, 3–4 orange, 5–6 red-orange, 7–8 red, 9–10 purple. */
export const DOD_COLORS = [0, 0xe9cf5b, 0xe9cf5b, 0xf08c3a, 0xf08c3a, 0xe05a2e, 0xe05a2e, 0xc42b3a, 0xc42b3a, 0x7d2a8c, 0x7d2a8c] as const;

export const HOUSE_COLORS = {
  sheathing: 0xc8b08a,
  plywood: 0xb8935a,
  rafter: 0xc9a36b,
  glass: 0x6f8fa6,
  brokenGlass: 0x1c2024,
  garageDoor: 0xe6e2da,
  frontDoor: 0x7a2e2a,
  backDoor: 0xe6e2da,
  drywall: 0xd9d4c7,
  slab: 0x9a978f,
  sill: 0x8a6a45,
  bolt: 0x3a3c40,
} as const;

type Q = [number, number, number, number];
export interface Inst {
  p: [number, number, number];
  q: Q;
  s: [number, number, number];
  color: number;
}

export const MESHES = ["panels", "panes", "garage", "doors", "roof", "rafters", "gables", "partitions", "slab", "sills", "bolts"] as const;
export type MeshName = (typeof MESHES)[number];
export type HouseDraw = Record<MeshName, Inst[]>;

/** Slab top (m): shared with the impact envelope (Spec 10). */
const SLAB = IMPACT.slabTop;
const BOLTS = 8;
/** Slots a near, intact house takes, about: all the far ones may come near. */
const INTACT = 24;

const yawQ = (a: number): Q => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
function mul(a: Q, b: Q): Q {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
}
const pitchQ = (a: number): Q => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];

/** Pure: the visible component instances of a house (REND-08). */
export function houseInstances(b: Building, damageColors: boolean): HouseDraw {
  const d: HouseDraw = { panels: [], panes: [], garage: [], doors: [], roof: [], rafters: [], gables: [], partitions: [], slab: [], sills: [], bolts: [] };
  const tint = damageColors && b.dod > 0 ? DOD_COLORS[b.dod]! : null;
  const H = b.wallHeight;
  const w = (lx: number, ly: number, lz: number, shifted = true): [number, number, number] => {
    const v = toWorld(b, lx, ly, lz, shifted);
    return [v.x, v.y, v.z];
  };
  const swept = !!b.sweep.failed;

  if (b.detail) {
    // Detailed house (Spec 09 slice B): its members are drawn by the detail layer; the slab
    // here matches the detail model's (flush with the wall frames).
    d.slab.push({ p: w(0, 0, 0, false), q: yawQ(b.yaw), s: [b.width + LUMBER.stud[1], SLAB, b.depth + LUMBER.stud[1]], color: HOUSE_COLORS.slab });
    return d;
  }
  d.slab.push({ p: w(0, 0, 0, false), q: yawQ(b.yaw), s: [b.width + 0.6, SLAB, b.depth + 0.6], color: HOUSE_COLORS.slab });

  const floorUp = !!b.floor && !b.floor.failed;
  if (floorUp) d.partitions.push({ p: w(0, SLAB + TWO_STORY.storyHeight - TWO_STORY.floorDepth / 2, 0), q: yawQ(b.yaw), s: [b.width + 0.1, TWO_STORY.floorDepth, b.depth + 0.1], color: HOUSE_COLORS.plywood });
  b.panels.forEach((panel, i) => {
    const t = faceTangent(panel.face);
    const n = LOCAL_NORMALS[panel.face]!;
    const q = yawQ(b.yaw + Math.atan2(-t.z, t.x));
    const c = panelCenter(b, panel, 0);
    const base = SLAB + panelBase(b, panel);
    // The ground walls are drawn up to the floor above them, over its rim.
    const tall = panel.ground && floorUp ? TWO_STORY.storyHeight : panelHeight(b, panel);
    if (panel.failed) {
      if (b.floor && !panel.ground) {
        // An upper wall's sill goes with its floor.
        if (floorUp) d.sills.push({ p: w(c.x, base, c.z), q, s: [panel.len, 0.06, 0.15], color: HOUSE_COLORS.sill });
      } else if (!swept) d.sills.push({ p: w(c.x, SLAB, c.z, false), q, s: [panel.len, 0.06, 0.15], color: HOUSE_COLORS.sill });
      return;
    }
    // Bare sheathing always shows through the damage tint: stripped walls must look stripped.
    const stripped = !!b.siding[i]!.failed;
    d.panels.push({ p: w(c.x, base + tall / 2, c.z), q, s: [panel.len, tall, 0.15], color: stripped ? HOUSE_COLORS.sheathing : tint ?? b.wallColor });
    if (panel.isGarage && b.garage && !b.garage.failed) {
      d.garage.push({ p: w(c.x + n.x * 0.09, SLAB + LAYOUT.garageHeight / 2, c.z + n.z * 0.09), q, s: [Math.min(LAYOUT.garageWidth, panel.len * 0.9), LAYOUT.garageHeight, 0.04], color: HOUSE_COLORS.garageDoor });
    }
  });
  // Front and back doors, where the detailed house has its own; each stands and goes with its wall.
  for (const face of [3, 1] as const) {
    const panel = b.panels[doorPanel(b, face)]!;
    if (panel.failed) continue;
    const { width, height } = DOOR.exterior;
    const c = panelCenter(b, panel, 0);
    d.doors.push({ p: w(townDoorX(b, face), SLAB + height / 2, c.z + LOCAL_NORMALS[face]!.z * 0.09), q: yawQ(b.yaw), s: [width, height, 0.04], color: face === 3 ? HOUSE_COLORS.frontDoor : HOUSE_COLORS.backDoor });
  }
  for (const pane of b.panes) {
    const panel = b.panels[pane.panel]!;
    if (panel.failed) continue;
    const t = faceTangent(panel.face);
    const n = LOCAL_NORMALS[panel.face]!;
    const c = panelCenter(b, panel, 0);
    d.panes.push({
      p: w(c.x + n.x * 0.09, SLAB + panelBase(b, panel) + LAYOUT.paneSill + LAYOUT.paneSize / 2, c.z + n.z * 0.09),
      q: yawQ(b.yaw + Math.atan2(-t.z, t.x)),
      s: [LAYOUT.paneSize, LAYOUT.paneSize, 0.04],
      color: pane.failed ? HOUSE_COLORS.brokenGlass : HOUSE_COLORS.glass,
    });
  }

  // Roof: sections on standing bays; rafters where the deck is gone.
  for (const s of b.sections) {
    if (b.bays[s.col]!.failed || s.deck) continue;
    const g = sectionGeometry(b, b.nx, s);
    d.roof.push({
      p: w(g.center.x, SLAB + g.center.y, g.center.z),
      q: mul(yawQ(b.yaw), pitchQ(g.pitch)),
      s: [g.width, 0.15, g.length],
      color: s.cover ? HOUSE_COLORS.plywood : tint ?? b.roofColor,
    });
  }
  for (let col = 0; col < b.nx; col++) {
    if (b.bays[col]!.failed) continue;
    for (const slope of [-1, 1] as const) {
      const exposed = b.sections.some((s) => s.col === col && s.slope === slope && s.deck);
      if (!exposed) continue;
      const g0 = sectionGeometry(b, b.nx, { col, slope, row: 0, edge: false, area: 0, coverCap: 0, deckCap: 0, cover: null, deck: null });
      const g1 = sectionGeometry(b, b.nx, { col, slope, row: 1, edge: false, area: 0, coverCap: 0, deckCap: 0, cover: null, deck: null });
      for (const f of [0.25, 0.75]) {
        const x = g0.center.x - g0.width / 2 + f * g0.width;
        d.rafters.push({
          p: w(x, SLAB + (g0.center.y + g1.center.y) / 2 - 0.1, (g0.center.z + g1.center.z) / 2),
          q: mul(yawQ(b.yaw), pitchQ(g0.pitch)),
          s: [0.05, 0.14, g0.length * 2],
          color: HOUSE_COLORS.rafter,
        });
      }
    }
  }
  for (const [face, col] of [[0, b.nx - 1], [2, 0]] as const) {
    // The gable sits on its end wall and goes with the end bay.
    if (b.bays[col]!.failed || b.panels.some((p) => p.face === face && p.failed)) continue;
    const x = (face === 0 ? 1 : -1) * (b.width / 2);
    const stripped = b.panels.some((p, i) => p.face === face && !p.ground && b.siding[i]!.failed);
    d.gables.push({ p: w(x, SLAB + H, 0), q: yawQ(b.yaw), s: [0.15, b.roofRise, b.depth], color: stripped ? HOUSE_COLORS.sheathing : tint ?? b.wallColor });
  }
  // Interior walls where the debris model releases them (Spec 04 v2.4), on the slab.
  const Hi = lowerWall(b);
  b.partitions.forEach((pt, i) => {
    if (pt.failed) return;
    for (const iw of interiorWalls(b, "partition", i))
      d.partitions.push({ p: w(iw.x, SLAB + Hi / 2, iw.z), q: yawQ(b.yaw), s: iw.alongX ? [iw.len, Hi, 0.12] : [0.12, Hi, iw.len], color: HOUSE_COLORS.drywall });
  });
  // Interior core room (closet/bath): a small solid box near the center.
  if (!b.coreRoom.failed) d.partitions.push({ p: w(CORE_ROOM.x(b), SLAB + Hi / 2, CORE_ROOM.z(b)), q: yawQ(b.yaw), s: [CORE_ROOM.sx, Hi, CORE_ROOM.sz], color: HOUSE_COLORS.drywall });
  if (swept) {
    for (let i = 0; i < BOLTS; i++) {
      const a = (i / BOLTS) * Math.PI * 2;
      const lx = Math.sign(Math.cos(a)) * Math.min(Math.abs(Math.cos(a)) * 1.5, 1) * (b.width / 2 - 0.1);
      const lz = Math.sign(Math.sin(a)) * Math.min(Math.abs(Math.sin(a)) * 1.5, 1) * (b.depth / 2 - 0.1);
      d.bolts.push({ p: w(lx, SLAB + 0.12, lz, false), q: yawQ(b.yaw), s: [0.04, 0.25, 0.04], color: HOUSE_COLORS.bolt });
    }
  }
  return d;
}

/** Lists whose boxes can abut in one plane. */
const FLAT: ReadonlySet<MeshName> = new Set(["panels", "roof", "sills"]);
/** The box lists, in the order they are drawn. */
const BOXES = ["panels", "panes", "garage", "doors", "roof", "rafters", "partitions", "slab", "sills", "bolts"] as const satisfies readonly MeshName[];
const SAME = 1e-6;

/**
 * Boxes that share a whole side, turned alike and in one color, as one box (REND-44): together they are that box, so the picture is the same.
 * An intact wall is one box instead of three to five, an intact roof slope one instead of six or eight. `seam`: how far neighbors reach into each
 * other (m).
 */
export function joined(list: readonly Inst[], seam = 0): Inst[] {
  let out: Inst[] = list.map((i) => ({ p: [...i.p], q: i.q, s: [...i.s], color: i.color }));
  // (Along the wall or the eave, then up the slope, then a story onto the one below.)
  for (const axis of [0, 2, 1] as const) {
    const n = out.length;
    if (n < 2) break;
    // Those that can join lie in one row: the same but for how far along they are. Sorted by all that, they are next to each other.
    if (rows.length < ROW * n) rows = new Float64Array(2 * ROW * n);
    const order: number[] = [];
    for (let i = 0; i < n; i++) {
      order.push(i);
      toRow(out[i]!, axis, ROW * i);
    }
    order.sort((i, j) => inRow(i, j) || rows[ROW * i + AT]! - rows[ROW * j + AT]! || i - j);
    let gone: Set<number> | null = null;
    for (let k = 0, end: number; k < n; k = end) {
      const first = order[k]!;
      let [last, keep] = [first, first];
      for (end = k + 1; end < n; end++) {
        const next = order[end]!;
        if (inRow(first, next) !== 0) break;
        if (Math.abs(rows[ROW * next + AT]! - rows[ROW * last + AT]! - (out[last]!.s[axis] + out[next]!.s[axis]) / 2 + seam) > SAME) break;
        last = next;
        keep = Math.min(keep, next);
      }
      if (last === first) continue;
      // From the first one's near end to the last one's far end, in the place of whichever came first in the list.
      const [from, to] = [rows[ROW * first + AT]! - out[first]!.s[axis] / 2, rows[ROW * last + AT]! + out[last]!.s[axis] / 2];
      const a = out[keep]!;
      const by = (from + to) / 2 - rows[ROW * keep + AT]!;
      along(a.q, axis);
      for (const c of [0, 1, 2] as const) a.p[c] += by * dir[c]!;
      a.s[axis] = to - from;
      gone ??= new Set();
      for (let m = k; m < end; m++) if (order[m] !== keep) gone.add(order[m]!);
    }
    if (gone) out = out.filter((_, i) => !gone.has(i));
  }
  return out;
}

/** What two boxes of a row have in common, in whole steps (color, size and place across it, turn), and how far along it a box is (m). */
const ROW = 10;
const AT = 9;
let rows = new Float64Array(ROW * 64);
/** To a tenth of a millimetre, with the steps' edges where no plan has a round number. */
const step = (v: number): number => Math.floor(v * 1e4 + 0.3137);
function inRow(i: number, j: number): number {
  for (let k = 0; k < AT; k++) {
    const d = rows[ROW * i + k]! - rows[ROW * j + k]!;
    if (d) return d;
  }
  return 0;
}
/** A turned box's own axis in the world. */
const dir = [0, 0, 0];
function along([x, y, z, w]: Inst["q"], axis: number): void {
  if (axis === 0) [dir[0], dir[1], dir[2]] = [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)];
  else if (axis === 1) [dir[0], dir[1], dir[2]] = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)];
  else [dir[0], dir[1], dir[2]] = [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
}
function toRow(a: Inst, axis: 0 | 1 | 2, o: number): void {
  const on = (k: number) => {
    along(a.q, k);
    return a.p[0] * dir[0]! + a.p[1] * dir[1]! + a.p[2] * dir[2]!;
  };
  const [u, v] = [(axis + 1) % 3, (axis + 2) % 3] as [0 | 1 | 2, 0 | 1 | 2];
  rows[o] = a.color;
  rows[o + 1] = step(a.s[u]);
  rows[o + 2] = step(a.s[v]);
  rows[o + 3] = step(on(u));
  rows[o + 4] = step(on(v));
  for (let k = 0; k < 4; k++) rows[o + 5 + k] = step(a.q[k]!);
  rows[o + AT] = on(axis);
}

/** What is left out of a far house: smaller than half a pixel there (REND-45). */
const SMALL: ReadonlySet<MeshName> = new Set(["panes", "doors", "rafters", "sills", "bolts"]);

/** Nothing open to the weather but windows and doors: what is inside can't be seen from outside. */
const closed = (b: Building): boolean =>
  !b.detail && !b.panels.some((p) => p.failed) && !b.bays.some((p) => p.failed) && !b.sections.some((s) => s.deck) && !b.floor?.failed;

/**
 * A house as it goes to the graphics card (REND-44): boxes about their middle, and the gables. A far one (REND-45) without its small parts;
 * where it is whole, also with its walls as one block. Every wall and piece of roof that is gone is gone there too. `inside`: with what stands
 * within, though nothing is open.
 */
export function houseParts(b: Building, damageColors: boolean, far = false, inside = !far): { boxes: Inst[]; gables: Inst[] } {
  const d = houseInstances(b, damageColors);
  // (The slab is given by its underside.)
  for (const s of d.slab) s.p[1] += s.s[1] / 2;
  let { gables } = d;
  const lists = Object.fromEntries(BOXES.map((k) => [k, FLAT.has(k) ? joined(d[k]) : d[k]])) as Record<(typeof BOXES)[number], Inst[]>;
  if (!inside && closed(b)) lists.partitions = [];
  if (far) {
    for (const k of BOXES) if (SMALL.has(k)) lists[k] = [];
    if (closed(b)) {
      const walls = lists.panels;
      if (walls.length === 4 && walls.every((w) => w.color === walls[0]!.color)) {
        const { p, s, color } = walls[0]!;
        const at = toWorld(b, 0, 0, 0);
        // (Down to the ground, over the edge of its slab, unless it was pushed off that.)
        const foot = b.shift ? p[1] - s[1] / 2 : 0;
        if (!foot) lists.slab = [];
        const top = p[1] + s[1] / 2;
        lists.panels = [{ p: [at.x, (foot + top) / 2, at.z], q: yawQ(b.yaw), s: [b.width + s[2], top - foot, b.depth + s[2]], color }];
        // The two gables as one, under the whole roof.
        const [g] = gables;
        if (gables.length === 2 && gables.every((o) => o.color === g!.color)) gables = [{ ...g!, p: [at.x, g!.p[1], at.z], s: [b.width + g!.s[0], g!.s[1], g!.s[2]] }];
      }
    }
  }
  return { boxes: BOXES.flatMap((k) => lists[k]), gables };
}

function gableGeometry(): THREE.BufferGeometry {
  // Unit triangular prism: base along Z (−0.5..0.5) at y = 0, apex at y = 1, thickness along X.
  const g = new THREE.BufferGeometry();
  const v = [
    -0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 1, 0,
    0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 1, 0,
  ];
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  g.setIndex([0, 1, 2, 3, 4, 5, 0, 2, 5, 0, 5, 4, 1, 3, 5, 1, 5, 2, 0, 4, 3, 0, 3, 1]);
  g.computeVertexNormals();
  return g;
}

export interface HouseLayer {
  readonly group: THREE.Group;
  /** Rebuild houses whose damage changed (or everything after a reset / color change), and those that became near or far for `eye`. */
  sync(buildings: readonly Building[], damageColors: boolean, eye?: Eye | null): void;
  /** Draw those in view only (REND-51); until then all are drawn. `far`: from how far on shapes are simple (m, Eye.far). */
  show(frustum: THREE.Frustum, far?: number): void;
}

const MOST_GABLES = 2;

const HALF = Math.SQRT1_2;
/** The same box, with its thinnest side as its local Y. */
export function flatwise({ p, q, s, color }: Inst): Inst {
  if (s[1] <= s[0] && s[1] <= s[2]) return { p, q, s, color };
  return s[2] <= s[0] ? { p, q: mul(q, [HALF, 0, 0, HALF]), s: [s[0], s[2], s[1]], color } : { p, q: mul(q, [0, 0, -HALF, HALF]), s: [s[1], s[0], s[2]], color };
}

/** Homes drawn together: all of a hand-made town, or those of a generated one that the storm has changed in one square of the ground (its own small
 *  buffers, so that more of them never have the whole layer sent anew). */
interface Square {
  boxes: RunMesh;
  /** What is thicker than FAR_SHAPES.thin: whole also from afar. */
  solid: RunMesh | null;
  gables: RunMesh;
  homes: number;
  /** Pictures since a home of it was written. */
  quiet: number;
}

export function createHouseLayer(): HouseLayer {
  const group = new THREE.Group();
  const [box, gable] = [new THREE.BoxGeometry(1, 1, 1), gableGeometry()];
  // (By these names a generated town's tiles find the shapes: townView.ts.)
  [box.name, gable.name] = ["box", "gable"];
  const [plain, twoSided] = [new THREE.MeshLambertMaterial(), new THREE.MeshLambertMaterial({ side: THREE.DoubleSide })];
  const flat = { shape: flatBox(box), size: FAR_SHAPES.thin };
  const mesh = (g: THREE.BufferGeometry, step?: number, simple: Simple | null = null) => new RunMesh(group, g, g === gable ? twoSided : plain, step, simple);
  const squares: Square[] = [{ boxes: mesh(box), solid: null, gables: mesh(gable, MOST_GABLES), homes: 0, quiet: 0 }];
  const bySquare = new Map<string, Square>();
  /** Each home's square, and its number there. */
  let at: { o: Square; k: number }[] = [];
  let distance = new FarList(0, () => ({ x: 0, z: 0 }));
  let lastList: readonly Building[] | null = null;
  let lastColors: boolean | null = null;
  let revs: number[] = [];
  const thick = (b: Inst): boolean => Math.min(...b.s) > FAR_SHAPES.thin;

  /** More homes, each in its square, in the order they come. */
  function append(more: readonly Building[], parts: readonly ReturnType<typeof houseParts>[]): void {
    const lists = new Map<Square, ReturnType<typeof houseParts>[]>();
    more.forEach((b, k) => {
      const key = `${Math.floor(b.x / FAR_SHAPES.square)} ${Math.floor(b.z / FAR_SHAPES.square)}`;
      let o = bySquare.get(key);
      if (!o) {
        bySquare.set(key, (o = { boxes: mesh(box, undefined, flat), solid: mesh(box, 1), gables: mesh(gable, MOST_GABLES), homes: 0, quiet: 0 }));
        squares.push(o);
      }
      at.push({ o, k: o.homes++ });
      if (!lists.has(o)) lists.set(o, []);
      lists.get(o)!.push(parts[k]!);
    });
    for (const [o, l] of lists) {
      o.boxes.append(l.map((h) => h.boxes.filter((b) => !thick(b)).map(flatwise)));
      o.solid!.append(l.map((h) => h.boxes.filter(thick)));
      o.gables.append(l.map((h) => h.gables));
      o.quiet = 0;
    }
  }

  return {
    group,
    sync(buildings, damageColors, eye = null) {
      if (buildings !== lastList) {
        distance = new FarList(buildings.length, (i) => buildings[i]!);
        distance.crossed(eye);
        const all = buildings.map((b, i) => houseParts(b, damageColors, !!distance.far[i]));
        const cells = inCells(buildings.length, (i) => buildings[i]!);
        for (const o of squares.splice(1)) for (const r of [o.boxes, o.solid!, o.gables]) r.dispose();
        bySquare.clear();
        const [first] = squares as [Square];
        first.boxes.build(all.map((h) => h.boxes), cells, INTACT * buildings.length);
        first.gables.build(all.map((h) => h.gables), cells);
        at = buildings.map((_, k) => ({ o: first, k }));
        revs = buildings.map((b) => b.rev);
      } else {
        // (A generated town's list grows: the homes something has happened to.)
        const n = revs.length;
        if (buildings.length > n) {
          distance.grow(buildings.length, eye);
          const more = buildings.slice(n);
          append(more, more.map((b, k) => houseParts(b, damageColors, !!distance.far[n + k])));
          for (const b of more) revs.push(b.rev);
        }
        const crossed = new Set(distance.crossed(eye, FAR_SHAPES.houses));
        for (let i = 0; i < n; i++) {
          const b = buildings[i]!;
          if (damageColors === lastColors && revs[i] === b.rev && !crossed.has(i)) continue;
          revs[i] = b.rev;
          const h = houseParts(b, damageColors, !!distance.far[i]);
          const { o, k } = at[i]!;
          if (o.solid) {
            o.boxes.write(k, h.boxes.filter((b) => !thick(b)).map(flatwise), crossed.has(i));
            o.solid.write(k, h.boxes.filter(thick), crossed.has(i));
          } else o.boxes.write(k, h.boxes, crossed.has(i));
          o.gables.write(k, h.gables);
          o.quiet = 0;
        }
      }
      lastList = buildings;
      lastColors = damageColors;
      // The storm is past a square: its homes need no room to grow (one square a picture; a hand-made town keeps its room).
      const past = squares.findIndex((o, k) => k > 0 && ++o.quiet > FAR_SHAPES.quiet && o.quiet < Infinity);
      if (past > 0) {
        const o = squares[past]!;
        for (const r of [o.boxes, o.solid, o.gables]) r?.tighten();
        o.quiet = Infinity;
      }
      for (const o of squares) for (const r of [o.boxes, o.solid, o.gables]) r?.done();
    },
    show(frustum, far) {
      for (const o of squares) for (const r of [o.boxes, o.solid, o.gables]) r?.show(frustum, far);
    },
  };
}
