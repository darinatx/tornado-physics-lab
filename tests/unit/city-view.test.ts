import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { CITY_VIEW } from "../../src/config/render";
import { CITY } from "../../src/sim/city";
import { createWorld } from "../../src/sim/world";
import { FULL, middleOf, PERIOD, TILE, TileField } from "../../src/render/cityTiles";
import type { Tile, TileEye } from "../../src/render/cityTiles";
import { createCityView } from "../../src/render/cityView";
import { wholeBoxes } from "../../src/render/blocks";
import { simpleFrom } from "../../src/render/farShapes";
import { BARK } from "../../src/render/trees";

const FAR = simpleFrom(50, 1080);
const camera = (at: [number, number, number], to: [number, number, number]) => {
  const c = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 30000);
  c.position.set(...at);
  c.lookAt(...to);
  c.updateMatrixWorld();
  return c;
};
const eyeOf = (c: THREE.Camera): TileEye => ({ x: c.position.x, y: c.position.y, z: c.position.z, far: FAR });

describe("Spec 06 — a city to the horizon, for the look", () => {
  const W = createWorld(1, true, undefined, undefined, undefined, undefined, "mixed");
  const view = createCityView(1);
  type At = { x: number; z: number };
  const bark = new THREE.Color(BARK).toArray();
  /** What is drawn now, as the graphics card reads it: each mesh's own range of its buffer. Simple shapes: buildings and trees. In full: the middles of all
   *  boxes (a building is there if one lies at its own middle, or, where its floor is hidden, where the first of its boxes belongs) and the trunks. */
  const drawn = () => {
    const out = { simple: [] as (At & { w: number; d: number })[], crowns: [] as At[], boxes: [] as At[], trunks: [] as At[], draws: 0 };
    for (const g of view.group.children as THREE.Group[]) {
      if (!g.visible) continue;
      for (const o of g.children as THREE.Mesh[]) {
        if (!o.visible) continue;
        out.draws++;
        const packed = (o.geometry.attributes.aBox ?? o.geometry.attributes.aTree) as THREE.InterleavedBufferAttribute | undefined;
        if (packed) {
          const [u, step] = [packed.data.array as Uint32Array, packed.data.stride];
          const n = (o.geometry as THREE.InstancedBufferGeometry).instanceCount;
          expect(packed.offset + (n - 1) * step).toBeLessThan(u.length);
          for (let i = packed.offset, k = 0; k < n; k++, i += step) {
            const [x, z] = [(u[i]! | 0) / 100 + g.position.x, (u[i + 1]! | 0) / 100 + g.position.z];
            if (step === 8) out.simple.push({ x, z, w: (u[i + 2]! & 0xffff) / 100, d: (u[i + 2]! >>> 16) / 100 });
            else out.crowns.push({ x, z });
          }
          continue;
        }
        const mesh = o as THREE.InstancedMesh;
        if (!mesh.isInstancedMesh) continue;
        const e = mesh.instanceMatrix as unknown as THREE.InterleavedBufferAttribute;
        const hue = mesh.instanceColor as unknown as THREE.InterleavedBufferAttribute | null;
        const list = o.geometry.attributes.position!.count === 24 && !o.geometry.attributes.color ? out.boxes : hue && bark.every((v, i) => Math.abs(hue.data.array[hue.offset + i]! - v) < 1e-6) ? out.trunks : null;
        for (let k = 0; list && k < mesh.count; k++) list.push({ x: e.data.array[e.offset + 16 * k + 12]! + g.position.x, z: e.data.array[e.offset + 16 * k + 14]! + g.position.z });
      }
    }
    return out;
  };
  /** A place to 5 cm, as one number. */
  const key = (o: At) => (Math.round(o.x * 20) + 2 ** 21) * 2 ** 22 + Math.round(o.z * 20) + 2 ** 21;
  const placeOf = (k: number): At => ({ x: (Math.floor(k / 2 ** 22) - 2 ** 21) / 20, z: ((k % 2 ** 22) - 2 ** 21) / 20 });
  /** Is it in there? (Rounding may fall either way.) */
  const isIn = (set: ReadonlySet<number>, o: At) => {
    if (set.has(key(o))) return true;
    for (let k = 0; k < 9; k++) if (set.has(key({ x: o.x + ((k % 3) - 1) * 0.05, z: o.z + (Math.floor(k / 3) - 1) * 0.05 }))) return true;
    return false;
  };
  const all = [...W.buildings, ...W.blocks];
  /** (Some stand on another's middle: a tower's penthouse.) */
  const places = new Set(all.map(key)).size / all.length;
  /** Where the first of its boxes stands. */
  const firstBox = (b: (typeof W.blocks)[number], o: At): At => {
    const box = wholeBoxes(b)[0]!;
    return { x: box.p[0] - b.x + o.x, z: box.p[2] - b.z + o.z };
  };
  const p = new THREE.Vector3();
  /** Is any of this building's outline in the picture, on the ground or at its eaves? */
  const onScreen = (c: THREE.PerspectiveCamera, b: (typeof all)[number], x: number, z: number) => {
    const [co, si] = [Math.cos(b.yaw), Math.sin(b.yaw)];
    const high = "height" in b ? b.height : b.wallHeight;
    for (const [i, k] of [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]] as const)
      for (const y of [0, high]) {
        const [u, v] = [(i * b.width) / 2, (k * b.depth) / 2];
        p.set(x + u * co + v * si, y, z - u * si + v * co).project(c);
        if (Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && p.z > -1 && p.z < 1) return true;
      }
    return false;
  };
  /** Everything on the screen within reach is drawn, in this very picture, and once. `list`: say how each is drawn, those off the screen too. */
  const complete = (c: THREE.PerspectiveCamera, list = false) => {
    view.update(c, eyeOf(c), 1080);
    const now = drawn();
    const simple = new Set(now.simple.map(key));
    expect(simple.size / now.simple.length, "each once").toBeGreaterThan(places - 0.001);
    const full = new Set(now.boxes.map(key));
    const how = new Map<number, "simple" | "full">();
    const ahead = c.getWorldDirection(new THREE.Vector3());
    let [n, missing, twice] = [0, 0, 0];
    const [tx, tz] = [Math.round(c.position.x / PERIOD.x), Math.round(c.position.z / PERIOD.z)];
    for (let iz = tz - 6; iz <= tz + 6; iz++)
      for (let ix = tx - 6; ix <= tx + 6; ix++)
        for (const b of all) {
          const o = { x: b.x + ix * PERIOD.x, z: b.z + iz * PERIOD.z };
          const d = Math.hypot(o.x - c.position.x, c.position.y, o.z - c.position.z);
          if (d > CITY_VIEW.reach + 1300) continue;
          // (Far outside the picture, 43° from its middle to a corner, there is nothing to ask.)
          const along = (o.x - c.position.x) * ahead.x + (0 - c.position.y) * ahead.y + (o.z - c.position.z) * ahead.z;
          if (along < 0.6 * d - 400) continue;
          const asked = d < CITY_VIEW.reach - 10 && onScreen(c, b, o.x, o.z);
          if (!asked && !list && (ix || iz)) continue;
          const s = isIn(simple, o);
          const f = isIn(full, o) || (!s && d < FAR + 500 && "type" in b && isIn(full, firstBox(b, o)));
          if (ix === 0 && iz === 0) {
            if (s || f) throw new Error(`the town itself is the sim's: ${b.id}`);
            continue;
          }
          if (s && f) twice++;
          if (s || f) how.set(key(o), f ? "full" : "simple");
          if (!asked) continue;
          n++;
          if (!s && !f) missing++;
        }
    expect({ missing, twice }, `from ${c.position.toArray()}`).toEqual({ missing: 0, twice: 0 });
    return { now, n, how };
  };

  test("REND-50: the town repeats by whole blocks, and nothing of it stands outside what is repeated", () => {
    expect(PERIOD.x % CITY.blockX).toBe(0);
    expect(PERIOD.z % CITY.blockZ).toBe(0);
    expect([CITY.extent - PERIOD.x, CITY.extent - PERIOD.z].every((d) => d >= 0 && d < CITY.blockX)).toBe(true);
    for (const o of [...W.buildings, ...W.blocks, ...W.vehicles!.specs, ...W.poles!.specs]) {
      expect(o.x >= PERIOD.x0 && o.x < PERIOD.x0 + PERIOD.x && o.z >= PERIOD.z0 && o.z < PERIOD.z0 + PERIOD.z).toBe(true);
    }
  });

  test("REND-50, TOWN-25: every tile in view within 12 km is drawn in the same picture, after a quick turn and a jump too, and none out of view", () => {
    // The first picture, then a turn right round in four, then jumps: across the city, high up, down to a street.
    const looks: [[number, number, number], [number, number, number]][] = [
      [[0, 100, 1500], [0, 20, -1500]],
      [[0, 100, 1500], [3000, 20, 1500]],
      [[0, 100, 1500], [0, 20, 4500]],
      [[0, 100, 1500], [-3000, 20, 1500]],
      [[40000, 100, -25000], [38000, 0, -26000]],
      [[-9000, 2500, 300], [-3000, 0, -5000]],
      [[7000, 3, 7010], [7100, 3, 7010]],
      [[0, 100, 0], [0, 0, -300]],
    ];
    for (const [at, to] of looks) {
      const c = camera(at, to);
      const { now, n } = complete(c);
      expect(n).toBeGreaterThan(0);
      // Out of view nothing is drawn: no more than a tile's width behind the camera.
      const ahead = c.getWorldDirection(new THREE.Vector3());
      const behind = [...now.simple, ...now.boxes].map((o) => new THREE.Vector3(o.x, 0, o.z).sub(c.position).dot(ahead));
      expect(behind.reduce((a, b) => Math.min(a, b), 0)).toBeGreaterThan(-Math.hypot(TILE.x, TILE.z) - 250);
      expect(now.draws).toBeLessThan(500);
    }
  });

  test("REND-50: a building that reaches out of its cell is drawn when only its far end is in the picture", () => {
    // How far each typed building reaches east out of the cell (a third of a tile) its middle stands in.
    const cell = TILE.x / CITY_VIEW.cells;
    const out = W.blocks
      .map((b) => {
        const east = PERIOD.x0 + (Math.floor((b.x - PERIOD.x0) / cell) + 1) * cell;
        const half = (Math.abs(Math.cos(b.yaw)) * b.width + Math.abs(Math.sin(b.yaw)) * b.depth) / 2;
        return { b, east, over: b.x + half - east };
      })
      .sort((a, b) => b.over - a.over)[0]!;
    expect(out.over).toBeGreaterThan(20);
    // In the town next door: the left edge of the picture runs along the cell's edge, halfway out to the building's end.
    const [x, z] = [out.east + out.over / 2 + 2 * PERIOD.x, out.b.z + 150];
    const c = camera([x, 8, z], [x, 8, z - 100]);
    c.rotateY(-Math.atan(Math.tan((25 * Math.PI) / 180) * (16 / 9)));
    c.updateMatrixWorld();
    for (let k = 0; k < 60; k++) view.update(c, eyeOf(c), 1080);
    const at = { x: out.b.x + 2 * PERIOD.x, z: out.b.z };
    expect(onScreen(c, out.b, at.x, at.z)).toBe(true);
    expect(complete(c, true).how.get(key(at))).toBe("full");
  });

  test("REND-50: near tiles come in full within a second, and are simple shapes until then and beyond", () => {
    const c = camera([20000, 100, 20000], [20000, 0, 17000]);
    const first = complete(c, true).how;
    const near = (k: number) => {
      const { x, z } = placeOf(k);
      return Math.hypot(x - 20000, 100, z - 20000);
    };
    const waiting = [...first].filter(([k, h]) => h === "simple" && near(k) < 0.94 * FAR).length;
    for (let k = 0; k < 60; k++) view.update(c, eyeOf(c), 1080);
    const { how, now } = complete(c, true);
    for (const [k, h] of how) {
      if (near(k) < 0.94 * FAR) expect(h, `${k}`).toBe("full");
      // (A cell is drawn as one, up to 410 m across.)
      if (near(k) > FAR + 410) expect(h, `${k}`).toBe("simple");
    }
    expect(waiting).toBeGreaterThan(1000);
    expect([...how.values()].filter((v) => v === "full").length).toBeGreaterThan(2000);
    // Trees go with them, once each.
    const [crowns, trunks] = [new Set(now.crowns.map(key)), new Set(now.trunks.map(key))];
    expect(trunks.size).toBeGreaterThan(5000);
    expect([...trunks].filter((k) => crowns.has(k)).length).toBeLessThan(5);
    // What was left behind is given up: no more is held after a long way than at its start.
    const held = view.stats().bytes;
    for (let k = 1; k <= 40; k++) view.update(camera([20000 + 1000 * k, 100, 20000], [20000 + 1000 * k, 0, 17000]), { x: 20000 + 1000 * k, y: 100, z: 20000, far: FAR }, 1080);
    for (let k = 0; k < 60; k++) view.update(camera([60000, 100, 20000], [60000, 0, 17000]), { x: 60000, y: 100, z: 20000, far: FAR }, 1080);
    expect(view.stats().bytes).toBeLessThan(1.3 * held);
    expect(view.stats().tiles).toBeLessThan(900);
  });

  test("REND-50: simple shapes have every building and tree of the town once, in its place and size", () => {
    const c = camera([0, 3000, 9000], [0, 0, 5000]);
    view.update(c, { ...eyeOf(c), far: 0 }, 1080);
    // Nine tiles side by side are one town.
    const [seen, trees] = [new Set<string>(), new Set<string>()];
    const south = (o: At) => Math.abs(middleOf(0, 3).x - o.x) < 1.5 * TILE.x && Math.abs(middleOf(0, 3).z - o.z) < 1.5 * TILE.z;
    const key = (x: number, z: number, ...v: number[]) => [x, z, ...v].map((n) => Math.round(n * 50)).join(",");
    // (Back to the town it repeats: three tiles south.)
    const now = drawn();
    for (const b of now.simple.filter(south)) seen.add(key(b.x, b.z - PERIOD.z, b.w, b.d));
    for (const t of now.crowns.filter(south)) trees.add(key(t.x, t.z - PERIOD.z));
    expect(now.simple.filter(south).length).toBe(all.length);
    const near = (set: Set<string>, x: number, z: number, ...rest: number[]) => {
      // (A centimetre's rounding may fall either way.)
      const [a, b, ...r] = [x, z, ...rest].map((n) => Math.round(n * 50));
      const off = [-1, 0, 1];
      return off.some((i) => off.some((k) => r.length === 0 ? set.has([a! + i, b! + k].join(",")) : off.some((w) => off.some((e) => set.has([a! + i, b! + k, r[0]! + w, r[1]! + e].join(","))))));
    };
    for (const b of W.buildings) expect(near(seen, b.x, b.z, b.width + 0.15, b.depth + 0.15), `house ${b.id}`).toBe(true);
    for (const b of W.blocks) expect(near(seen, b.x, b.z, b.width, b.depth), `building ${b.id}`).toBe(true);
    const inside = W.trees!.specs.filter((t) => t.x >= PERIOD.x0 && t.x < PERIOD.x0 + PERIOD.x && t.z >= PERIOD.z0 && t.z < PERIOD.z0 + PERIOD.z);
    for (const t of inside) expect(near(trees, t.x, t.z), `tree at ${t.x}, ${t.z}`).toBe(true);
  });

  test("REND-50: after a lost graphics context everything is made anew, and switched off it leaves nothing", () => {
    const c = camera([0, 100, 5000], [0, 0, 2000]);
    for (let k = 0; k < 20; k++) view.update(c, eyeOf(c), 1080);
    view.restored();
    expect(view.group.children.length).toBe(0);
    expect(view.stats().bytes).toBe(0);
    expect(complete(c).n).toBeGreaterThan(0);
    // What stands out there, seen from the side: about a tenth of a square metre to one of ground.
    expect(view.side.cover).toBeGreaterThan(0.05);
    expect(view.side.cover).toBeLessThan(0.2);
    const scene = new THREE.Scene();
    scene.add(view.group);
    view.dispose();
    expect([scene.children.length, view.group.children.length, view.stats().bytes]).toEqual([0, 0, 0]);
  });

  test("REND-50: a camera that hovers at the limit doesn't have tiles made over and over", () => {
    const f = new TileField();
    const all = () => true;
    const at = (z: number): TileEye => ({ x: 0, y: 50, z, far: FAR });
    // Back and forth over the very distance at which a tile ahead goes over to simple shapes.
    const edge = middleOf(0, 12).z - TILE.z / 2 - Math.sqrt(FAR ** 2 - 50 ** 2);
    for (let k = 0; k < 400; k++) f.update(at(edge + 20), all);
    const was = f.tiles.get("0,12")!;
    expect(was.d).toBeLessThan(FAR);
    f.update(at(edge - 20), all);
    expect(was.d).toBeGreaterThan(FAR);
    let made = 0;
    for (let k = 0; k < 200; k++) made += f.update(at(edge + (k % 2 ? 20 : -20)), all).full.length;
    expect(made).toBeLessThanOrEqual(2);
    expect([...f.tiles.values()].filter((t: Tile) => t.draw.includes(FULL)).length).toBeGreaterThan(20);
  });
});
