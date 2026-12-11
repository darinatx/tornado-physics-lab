/**
 * Furnishing a detailed house (Spec 14 v1.3): the house's contents inventory placed room by
 * room as members. Items back onto walls (cabinets screwed to the studs behind them), tables
 * stand in the open with their chairs, mattresses lie on their frames, and boxes of small
 * contents fill the floor along the walls, stacked. Everything is placed clear of the framing
 * already built (walls, drywall, doors, trim, the chimney) and of every doorway. Deterministic:
 * the inventory comes from the house's seed and the placement scans in a fixed order.
 */
import { CONTENTS, SLAB_TOP } from "../../config/structure";
import type { Vec3 } from "../math/vec";
import { floorPlan, qrot, shapePoints, type Member, type Q, type Shape } from "./framing";
import { houseContents, rooms, type Item, type Room } from "./contents";
import type { Level2Context } from "./level2";

const GRAVITY = 9.81;
const C = CONTENTS;
const EPS = 0.001;
const up: Vec3 = { x: 0, y: 1, z: 0 };
const yawQ = (a: number): Q => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];

interface Aabb {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

const overlaps = (a: Aabb, b: Aabb) => a.x0 < b.x1 - EPS && b.x0 < a.x1 - EPS && a.y0 < b.y1 - EPS && b.y0 < a.y1 - EPS && a.z0 < b.z1 - EPS && b.z0 < a.z1 - EPS;
const contains = (a: Aabb, p: Vec3) => p.x >= a.x0 && p.x <= a.x1 && p.y >= a.y0 && p.y <= a.y1 && p.z >= a.z0 && p.z <= a.z1;

function memberAabb(m: Pick<Member, "pos" | "q" | "collision">): Aabb {
  const out: Aabb = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const s of m.collision)
    for (const p of shapePoints(s)) {
      const r = qrot(m.q, p);
      const x = m.pos.x + r.x;
      const y = m.pos.y + r.y;
      const z = m.pos.z + r.z;
      out.x0 = Math.min(out.x0, x);
      out.x1 = Math.max(out.x1, x);
      out.y0 = Math.min(out.y0, y);
      out.y1 = Math.max(out.y1, y);
      out.z0 = Math.min(out.z0, z);
      out.z1 = Math.max(out.z1, z);
    }
  return out;
}

/** A side of a room's rectangle: which wall an item backs onto, and which way it faces. */
interface Side {
  /** Along x (front or back wall) or along z. */
  alongX: boolean;
  /** The wall line, the range along it, and the direction into the room (+1 or −1). */
  line: number;
  a0: number;
  a1: number;
  into: 1 | -1;
}

function sidesOf(r: Room["rects"][number]): Side[] {
  const s: Side[] = [
    { alongX: true, line: r.z1, a0: r.x0, a1: r.x1, into: -1 }, // back wall (+Z)
    { alongX: true, line: r.z0, a0: r.x0, a1: r.x1, into: 1 }, // front wall (−Z)
    { alongX: false, line: r.x0, a0: r.z0, a1: r.z1, into: 1 },
    { alongX: false, line: r.x1, a0: r.z0, a1: r.z1, into: -1 },
  ];
  // Longer walls first (beds and sofas go on the long walls), back wall first among equals.
  return s.sort((p, q) => q.a1 - q.a0 - (p.a1 - p.a0) || 0);
}

/** A placed item: its box, pose, and what it rests on or hangs from. */
interface Placed {
  item: Item;
  box: Aabb;
  pos: Vec3;
  yaw: number;
  /** Resting on the floor, on another placed item (index), or screwed to a member. */
  on: { floor: true } | { placed: number } | { member: number; normal: Vec3 };
}

/** Furnish the house (level 2): add its contents as members (Spec 14). */
export function addContents(ctx: Level2Context): void {
  const { b, add, connect, members } = ctx;
  const items = houseContents(b);
  const all = rooms(b);
  const H = 2.6;
  // Everything inside the house that contents must stay clear of.
  const inside = (a: Aabb) => a.x1 > -b.width / 2 && a.x0 < b.width / 2 && a.z1 > -b.depth / 2 && a.z0 < b.depth / 2 && a.y0 < SLAB_TOP + H && a.y1 > SLAB_TOP + EPS;
  const fixed: { m: Member; box: Aabb }[] = [];
  for (const m of members) {
    const box = memberAabb(m);
    if (inside(box)) fixed.push({ m, box });
  }
  // Doorways: kept clear both sides, the full height.
  const keepClear: Aabb[] = [];
  floorPlan(b).forEach((w) => {
    for (const d of w.doors) {
      const h = d.width / 2 + 0.05;
      keepClear.push(
        w.alongX
          ? { x0: d.at - h, x1: d.at + h, y0: 0, y1: 10, z0: w.c - C.doorClear, z1: w.c + C.doorClear }
          : { x0: w.c - C.doorClear, x1: w.c + C.doorClear, y0: 0, y1: 10, z0: d.at - h, z1: d.at + h },
      );
    }
  });
  for (const { m, box } of fixed)
    if ((m.kind === "door" && m.face >= 0) || m.kind === "garageDoor")
      keepClear.push({ x0: box.x0 - C.doorClear, x1: box.x1 + C.doorClear, y0: 0, y1: 10, z0: box.z0 - C.doorClear, z1: box.z1 + C.doorClear });
  const placed: Placed[] = [];
  const isFree = (a: Aabb) => !keepClear.some((k) => overlaps(k, a)) && !fixed.some((f) => overlaps(f.box, a)) && !placed.some((p) => overlaps(p.box, a));
  const inRect = (a: Aabb, r: Room["rects"][number]) => a.x0 >= r.x0 + C.gap - EPS && a.x1 <= r.x1 - C.gap + EPS && a.z0 >= r.z0 + C.gap - EPS && a.z1 <= r.z1 - C.gap + EPS;
  // The stud wall (exterior frame or partition) just behind a point on a wall.
  const wallBehind = (p: Vec3): number => {
    const hit = fixed.find((f) => (f.m.kind === "wallFrame" || f.m.kind === "partition") && contains(f.box, p));
    return hit ? hit.m.id : -1;
  };

  /** Footprint of an item [w, h, d] backed onto `side` at `a` (its near end along the wall). */
  const onSide = (it: Item, s: Side, a: number, y0: number): { box: Aabb; pos: Vec3; yaw: number; normal: Vec3 } => {
    const [w, h, d] = it.size;
    const back = s.line + s.into * C.gap;
    const front = back + s.into * d;
    const n0 = Math.min(back, front);
    const n1 = Math.max(back, front);
    const box = s.alongX ? { x0: a, x1: a + w, y0, y1: y0 + h, z0: n0, z1: n1 } : { x0: n0, x1: n1, y0, y1: y0 + h, z0: a, z1: a + w };
    const pos = { x: (box.x0 + box.x1) / 2, y: y0 + h / 2, z: (box.z0 + box.z1) / 2 };
    // Local +z points into the room (out from the wall), local +x along it.
    const normal = s.alongX ? { x: 0, y: 0, z: s.into } : { x: s.into, y: 0, z: 0 };
    const yaw = Math.atan2(normal.x, normal.z);
    return { box, pos, yaw, normal };
  };

  const tryWall = (it: Item, rs: readonly Room[], y0: number): boolean => {
    for (const room of rs)
      for (const r of room.rects)
        for (const s of sidesOf(r)) {
          for (let a = s.a0 + C.gap; a + it.size[0] <= s.a1 - C.gap + EPS; a += 0.05) {
            const f = onSide(it, s, a, y0);
            if (!inRect(f.box, r) || !isFree(f.box)) continue;
            let on: Placed["on"] = { floor: true };
            if (it.anchor.type === "wall") {
              // Just behind its back, at its mid-height: the studs it's screwed to.
              const back = s.line + s.into * C.gap;
              const p = s.alongX ? { x: f.pos.x, y: f.pos.y, z: back - s.into * 0.06 } : { x: back - s.into * 0.06, y: f.pos.y, z: f.pos.z };
              const id = wallBehind(p);
              if (id < 0) continue;
              on = { member: id, normal: f.normal };
            }
            placed.push({ item: it, box: f.box, pos: f.pos, yaw: f.yaw, on });
            return true;
          }
        }
    return false;
  };

  /** In the open: the free spot nearest `near` (the room's centre by default), with `clear`
   *  metres kept free all round. */
  const tryOpen = (it: Item, room: Room, near?: Vec3, clear = 0, yaw = 0): boolean => {
    const [w, h, d] = it.size;
    const [ex, ez] = Math.abs(Math.sin(yaw)) > 0.5 ? [d, w] : [w, d];
    let best: { box: Aabb; pos: Vec3; dist: number } | null = null;
    for (const r of room.rects) {
      const c = near ?? { x: (r.x0 + r.x1) / 2, y: 0, z: (r.z0 + r.z1) / 2 };
      for (let x = r.x0 + C.gap + ex / 2; x <= r.x1 - C.gap - ex / 2 + EPS; x += 0.05)
        for (let z = r.z0 + C.gap + ez / 2; z <= r.z1 - C.gap - ez / 2 + EPS; z += 0.05) {
          const dist = Math.hypot(x - c.x, z - c.z);
          if (best && dist >= best.dist) continue;
          const box = { x0: x - ex / 2, x1: x + ex / 2, y0: SLAB_TOP, y1: SLAB_TOP + h, z0: z - ez / 2, z1: z + ez / 2 };
          const room2 = { x0: box.x0 - clear, x1: box.x1 + clear, y0: box.y0, y1: box.y1, z0: box.z0 - clear, z1: box.z1 + clear };
          if (!isFree(clear ? room2 : box)) continue;
          best = { box, pos: { x, y: SLAB_TOP + h / 2, z }, dist };
        }
    }
    if (!best) return false;
    placed.push({ item: it, box: best.box, pos: best.pos, yaw, on: { floor: true } });
    return true;
  };

  const roomNamed = (n: Item["room"]) => all.find((r) => r.name === n);
  const others = (room: Room) => [room, ...all.filter((r) => r !== room && r.name !== "hall")];
  // Boxes per room are placed last, after every larger item.
  // Closet rods first: a closet is built in, the furniture goes round it.
  const hung = (x: Item) => x.anchor.type === "wall" && x.anchor.label.startsWith("Closet rod");
  const big = [...items.filter((x) => x.place !== "box" && hung(x)), ...items.filter((x) => x.place !== "box" && !hung(x))];
  const boxes = items.filter((x) => x.place === "box");
  for (const it of big) {
    const room = roomNamed(it.room);
    if (!room) continue;
    let ok = false;
    switch (it.place) {
      case "kitchenUpper":
        ok = tryWall(it, [room], SLAB_TOP + C.upper.bottom);
        break;
      case "center":
        // The table with room for its chairs round it.
        ok = tryOpen(it, room, undefined, C.item.chair.size[1] + 0.1);
        break;
      case "aroundTable": {
        const table = [...placed].reverse().find((p) => p.item.item === "Table" && p.item.room === it.room);
        if (table) {
          const [cw, ch, cd] = it.size;
          const t = table.box;
          const cx = (t.x0 + t.x1) / 2;
          const cz = (t.z0 + t.z1) / 2;
          const spots = [
            { x: cx - (t.x1 - t.x0) / 4, z: t.z0 - 0.03 - cd / 2 },
            { x: cx + (t.x1 - t.x0) / 4, z: t.z0 - 0.03 - cd / 2 },
            { x: cx - (t.x1 - t.x0) / 4, z: t.z1 + 0.03 + cd / 2 },
            { x: cx + (t.x1 - t.x0) / 4, z: t.z1 + 0.03 + cd / 2 },
            { x: t.x0 - 0.03 - cd / 2, z: cz },
            { x: t.x1 + 0.03 + cd / 2, z: cz },
          ];
          for (const s of spots) {
            const box = { x0: s.x - cw / 2, x1: s.x + cw / 2, y0: SLAB_TOP, y1: SLAB_TOP + ch, z0: s.z - cd / 2, z1: s.z + cd / 2 };
            if (!room.rects.some((r) => inRect(box, r)) || !isFree(box)) continue;
            placed.push({ item: it, box, pos: { x: s.x, y: SLAB_TOP + ch / 2, z: s.z }, yaw: 0, on: { floor: true } });
            ok = true;
            break;
          }
        }
        break;
      }
      case "nearSofa": {
        const sofa = placed.find((p) => p.item.item === "Sofa");
        if (sofa) {
          const n = qrot(yawQ(sofa.yaw), { x: 0, y: 0, z: 1 });
          const front = { x: sofa.pos.x + n.x * (sofa.item.size[2] / 2 + 0.45 + it.size[2] / 2), y: 0, z: sofa.pos.z + n.z * (sofa.item.size[2] / 2 + 0.45 + it.size[2] / 2) };
          ok = tryOpen(it, room, front, 0, sofa.yaw);
        }
        if (!ok) ok = tryOpen(it, room);
        break;
      }
      case "onFrame": {
        const frame = [...placed].reverse().find((p) => p.item.room === it.room && p.item.item.endsWith("bed frame"));
        if (frame) {
          const [w, h, d] = it.size;
          const [ex, ez] = Math.abs(Math.sin(frame.yaw)) > 0.5 ? [d, w] : [w, d];
          const y0 = frame.box.y1 + EPS;
          const box = { x0: frame.pos.x - ex / 2, x1: frame.pos.x + ex / 2, y0, y1: y0 + h, z0: frame.pos.z - ez / 2, z1: frame.pos.z + ez / 2 };
          if (isFree(box)) {
            placed.push({ item: it, box, pos: { x: frame.pos.x, y: y0 + h / 2, z: frame.pos.z }, yaw: frame.yaw, on: { placed: placed.indexOf(frame) } });
            ok = true;
          }
        }
        break;
      }
      default:
        ok = tryWall(it, [room], SLAB_TOP);
    }
    // Fallbacks: anywhere along a wall of its room, then of another room.
    if (!ok && it.place !== "onFrame" && it.place !== "kitchenUpper") ok = tryWall(it, others(room), SLAB_TOP);
    if (!ok && it.place === "kitchenUpper") ok = tryWall(it, others(room), SLAB_TOP + C.upper.bottom);
    // No wall left for it: free-standing in the open (a free item only).
    if (!ok && it.anchor.type === "free" && it.place !== "onFrame") for (const r of others(room)) if ((ok = tryOpen(it, r))) break;
  }

  // Boxes: a 0.5 m grid over each room, cells along the walls first, stacked.
  const cellsOf = (room: Room) => {
    const out: { x: number; z: number; edge: number }[] = [];
    for (const r of room.rects) {
      const nx = Math.floor((r.x1 - r.x0 - 2 * C.gap) / C.box.cell);
      const nz = Math.floor((r.z1 - r.z0 - 2 * C.gap) / C.box.cell);
      for (let i = 0; i < nx; i++)
        for (let k = 0; k < nz; k++) out.push({ x: r.x0 + C.gap + (i + 0.5) * C.box.cell, z: r.z0 + C.gap + (k + 0.5) * C.box.cell, edge: Math.min(i, nx - 1 - i, k, nz - 1 - k) });
    }
    return out.sort((a, c) => a.edge - c.edge || a.x - c.x || a.z - c.z);
  };
  const columns = new Map<Room, { cells: { x: number; z: number }[]; at: number; top: number; height: number }>();
  const placeBox = (it: Item, room: Room): boolean => {
    let col = columns.get(room);
    if (!col) {
      col = { cells: cellsOf(room), at: 0, top: -1, height: 0 };
      columns.set(room, col);
    }
    const [w, h, d] = it.size;
    while (col.at < col.cells.length) {
      const c = col.cells[col.at]!;
      const below = col.top >= 0 ? placed[col.top]! : null;
      if (col.height < (it.stack ?? 1)) {
        const y0 = below ? below.box.y1 + EPS : SLAB_TOP;
        const box = { x0: c.x - w / 2, x1: c.x + w / 2, y0, y1: y0 + h, z0: c.z - d / 2, z1: c.z + d / 2 };
        if (box.y1 < SLAB_TOP + H && isFree(box)) {
          placed.push({ item: it, box, pos: { x: c.x, y: y0 + h / 2, z: c.z }, yaw: 0, on: below ? { placed: col.top } : { floor: true } });
          col.top = placed.length - 1;
          col.height++;
          return true;
        }
      }
      col.at++;
      col.top = -1;
      col.height = 0;
    }
    return false;
  };
  for (const it of boxes) {
    const room = roomNamed(it.room);
    if (!room) continue;
    if (!placeBox(it, room)) for (const r of others(room)) if (r !== room && placeBox({ ...it, stack: Math.max(it.stack ?? 1, C.box.stack) }, r)) break;
  }

  // Members, then connections: a resting item's friction holds everything stacked on it.
  const ids: number[] = [];
  for (const p of placed) {
    const it = p.item;
    const [w, h, d] = it.size;
    const room = roomNamed(it.room)!;
    const shape: Shape = { size: [w, h, d], pos: { x: 0, y: 0, z: 0 }, q: [0, 0, 0, 1] };
    const level = "member" in p.on ? 2 : "placed" in p.on ? members[ids[p.on.placed]!]!.level + 1 : 1;
    ids.push(
      add({
        kind: it.kind, pos: p.pos, q: yawQ(p.yaw), shapes: [shape],
        mass: it.mass, area: 0, normal: up, face: -1, edge: false, level, color: it.color,
        ...(it.kind === "mattress" ? { plate: w * d } : {}),
        ...(it.anchor.type === "wall" && it.anchor.bears ? { bears: true } : {}),
        content: { item: it.item, room: it.room, core: room.core, dragArea: [h * d, w * d, w * h], ...(it.goods ? { goods: it.goods } : {}) },
      }),
    );
  }
  const load = placed.map((p) => p.item.mass);
  for (let i = placed.length - 1; i >= 0; i--) {
    const on = placed[i]!.on;
    if ("placed" in on) load[on.placed]! += load[i]!;
  }
  placed.forEach((p, i) => {
    const id = ids[i]!;
    const a = p.item.anchor;
    if ("member" in p.on) {
      if (a.type === "wall") connect(id, p.on.member, a.capacity, p.on.normal, a.label);
    } else if (a.type === "slab") {
      connect(id, -1, a.capacity, up, a.label);
    } else {
      const mu = a.type === "free" ? a.mu : C.mu.wood;
      const onWhat = "placed" in p.on ? ids[p.on.placed]! : -1;
      const label = onWhat < 0 ? "Resting on the floor (friction)" : p.item.kind === "mattress" ? "Resting on the bed frame (friction)" : "Resting on the item below (friction)";
      ctx.ownScatter.set(ctx.conCount(), 0);
      connect(id, onWhat, mu * load[i]! * GRAVITY, up, label);
    }
  });
}
