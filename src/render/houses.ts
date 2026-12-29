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
import { FarList } from "./farShapes";
import type { Eye } from "./farShapes";
import { SlotRuns } from "./slotRuns";
import { ChangedSlots } from "./uploads";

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
/** Slots made for each one in use at first: a house in pieces takes up to three times an intact one's. */
const ROOM = 2;
/** Slots a near, intact house takes, about: all the far ones may come near. */
const INTACT = 24;
/** Runs left behind are closed up once they take more than this share of the ones in use. */
const WASTE = 0.5;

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
  const out: Inst[] = list.map((i) => ({ p: [...i.p], q: i.q, s: [...i.s], color: i.color }));
  // (Along the wall or the eave, then up the slope, then a story onto the one below.)
  for (const axis of [0, 2, 1] as const) {
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3] as [0 | 1 | 2, 0 | 1 | 2];
    for (let i = 0; i < out.length; i++) {
      const a = out[i]!;
      // The box's own axis in the world.
      const [x, y, z, w] = a.q;
      const dir =
        axis === 0 ? [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)]
        : axis === 1 ? [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)]
        : [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
      for (let j = i + 1; j < out.length; j++) {
        const b = out[j]!;
        if (b.color !== a.color || Math.abs(b.s[u] - a.s[u]) > SAME || Math.abs(b.s[v] - a.s[v]) > SAME) continue;
        if (b.q.some((c, k) => Math.abs(c - a.q[k]!) > SAME)) continue;
        const d = [b.p[0] - a.p[0], b.p[1] - a.p[1], b.p[2] - a.p[2]] as const;
        const along = d[0] * dir[0]! + d[1] * dir[1]! + d[2] * dir[2]!;
        if (Math.abs(Math.abs(along) - (a.s[axis] + b.s[axis]) / 2 + seam) > SAME) continue;
        if (Math.hypot(d[0] - along * dir[0]!, d[1] - along * dir[1]!, d[2] - along * dir[2]!) > SAME) continue;
        // The middle of the two together, from a's end away from b.
        const by = (Math.sign(along) * (b.s[axis] - seam)) / 2;
        for (const k of [0, 1, 2] as const) a.p[k] += by * dir[k]!;
        a.s[axis] += b.s[axis] - seam;
        out.splice(j, 1);
        j = i;
      }
    }
  }
  return out;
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
}

const MOST_GABLES = 2;

export function createHouseLayer(): HouseLayer {
  const group = new THREE.Group();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const prism = gableGeometry();
  interface Part {
    mesh: THREE.InstancedMesh;
    /** The slots written since the last upload (REND-38). */
    changed: ChangedSlots;
  }
  let boxes: Part | null = null;
  let gables: Part | null = null;
  /** Each house's slots among the boxes. */
  let runs = new SlotRuns(0);
  let distance = new FarList(0, () => ({ x: 0, z: 0 }));
  let lastList: readonly Building[] | null = null;
  let lastColors: boolean | null = null;
  let revs: number[] = [];
  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const color = new THREE.Color();

  function make(geometry: THREE.BufferGeometry, side: THREE.Side, slots: number): Part {
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial({ side }), Math.max(slots, 1));
    mesh.frustumCulled = false;
    mesh.setColorAt(0, color.setHex(0xffffff));
    group.add(mesh);
    return { mesh, changed: new ChangedSlots() };
  }

  /** The parts from slot `at` on, and nothing in the rest of its `room`. */
  function put({ mesh, changed }: Part, at: number, room: number, list: readonly Inst[]): void {
    changed.add(at, room);
    for (let j = 0; j < room; j++) {
      const inst = list[j];
      if (!inst) {
        mesh.setMatrixAt(at + j, zero);
        continue;
      }
      pos.set(...inst.p);
      q.set(...inst.q);
      scl.set(...inst.s);
      mesh.setMatrixAt(at + j, m.compose(pos, q, scl));
      mesh.setColorAt(at + j, color.setHex(inst.color));
    }
  }

  /** Every house afresh, in new meshes with room for more parts than there are. */
  function build(buildings: readonly Building[], damageColors: boolean, eye: Eye | null): void {
    for (const p of [boxes, gables]) {
      if (!p) continue;
      group.remove(p.mesh);
      (p.mesh.material as THREE.Material).dispose();
      p.mesh.dispose();
    }
    runs = new SlotRuns(buildings.length);
    distance = new FarList(buildings.length, (i) => buildings[i]!);
    distance.crossed(eye);
    const all = buildings.map((b, i) => houseParts(b, damageColors, !!distance.far[i]));
    all.forEach((h, i) => runs.fit(i, h.boxes.length));
    boxes = make(box, THREE.FrontSide, ROOM * Math.max(runs.end, INTACT * buildings.length));
    gables = make(prism, THREE.DoubleSide, MOST_GABLES * buildings.length);
    all.forEach((h, i) => write(i, h));
    revs = buildings.map((b) => b.rev);
  }

  function write(i: number, h: ReturnType<typeof houseParts>): void {
    put(boxes!, runs.start(i), runs.room(i), h.boxes);
    put(gables!, MOST_GABLES * i, MOST_GABLES, h.gables);
  }

  /** Close up the runs left behind. */
  function pack(): void {
    const { mesh, changed } = boxes!;
    const [m0, c0] = [mesh.instanceMatrix.array as Float32Array, mesh.instanceColor!.array as Float32Array];
    const [from, colors] = [m0.slice(0, 16 * runs.end), c0.slice(0, 3 * runs.end)];
    runs.pack((a, b, room) => {
      m0.set(from.subarray(16 * a, 16 * (a + room)), 16 * b);
      c0.set(colors.subarray(3 * a, 3 * (a + room)), 3 * b);
    });
    changed.add(0, runs.end);
  }

  return {
    group,
    sync(buildings, damageColors, eye = null) {
      const crossed = new Set(buildings === lastList ? distance.crossed(eye, FAR_SHAPES.houses) : []);
      let all = buildings !== lastList;
      if (!all)
        for (let i = 0; i < buildings.length; i++) {
          const b = buildings[i]!;
          if (damageColors === lastColors && revs[i] === b.rev && !crossed.has(i)) continue;
          revs[i] = b.rev;
          const h = houseParts(b, damageColors, !!distance.far[i]);
          const left = runs.fit(i, h.boxes.length, crossed.has(i));
          // (No room left: all of them again, in larger buffers.)
          if (runs.end > boxes!.mesh.instanceMatrix.count) {
            all = true;
            break;
          }
          if (left) put(boxes!, left.start, left.room, []);
          write(i, h);
        }
      if (all) build(buildings, damageColors, eye);
      else if (runs.end > (1 + WASTE) * runs.held) pack();
      lastList = buildings;
      lastColors = damageColors;
      boxes!.mesh.count = runs.end;
      for (const p of [boxes!, gables!]) p.changed.mark(p.mesh.instanceMatrix, p.mesh.instanceColor);
    },
  };
}
