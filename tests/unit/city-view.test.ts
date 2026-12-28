import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { CITY_VIEW } from "../../src/config/render";
import { CITY } from "../../src/sim/city";
import { createWorld } from "../../src/sim/world";
import { middleOf, PERIOD, TILE, TileField } from "../../src/render/cityTiles";
import type { Tile, TileEye } from "../../src/render/cityTiles";
import { createCityView } from "../../src/render/cityView";
import { simpleFrom } from "../../src/render/farShapes";

const FAR = simpleFrom(50, 1080);
const camera = (at: [number, number, number], to: [number, number, number]) => {
  const c = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 30000);
  c.position.set(...at);
  c.lookAt(...to);
  c.updateMatrixWorld();
  return c;
};
const eyeOf = (c: THREE.Camera): TileEye => ({ x: c.position.x, y: c.position.y, z: c.position.z, far: FAR });
/** Is any of a tile's ground in the picture? By points on it, apart from how the view itself decides. */
function onScreen(c: THREE.PerspectiveCamera, ix: number, iz: number): boolean {
  const m = middleOf(ix, iz);
  const p = new THREE.Vector3();
  for (let i = 0; i <= 12; i++)
    for (let k = 0; k <= 12; k++) {
      p.set(m.x + (i / 12 - 0.5) * TILE.x, 0, m.z + (k / 12 - 0.5) * TILE.z);
      if (p.distanceTo(c.position) > CITY_VIEW.reach) continue;
      p.project(c);
      if (Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && p.z > -1 && p.z < 1) return true;
    }
  return false;
}
const town = (t: { ix: number; iz: number }) => Math.abs(t.ix) <= 1 && Math.abs(t.iz) <= 1;

describe("Spec 06 — a city to the horizon, for the look", () => {
  const W = createWorld(1, true, undefined, undefined, undefined, undefined, "mixed");
  const view = createCityView(1);
  const shown = () => {
    const out = new Map<string, "simple" | "full">();
    for (const g of view.group.children as THREE.Group[]) {
      if (!g.visible) continue;
      const key = `${Math.round((g.position.x - TILE.cx) / TILE.x)},${Math.round((g.position.z - TILE.cz) / TILE.z)}`;
      expect(out.has(key), `${key} drawn once`).toBe(false);
      out.set(key, g.children.some((o) => (o as THREE.InstancedMesh).isInstancedMesh) ? "full" : "simple");
    }
    return out;
  };
  /** Everything on the screen within reach is drawn, in this very picture. */
  const complete = (c: THREE.PerspectiveCamera) => {
    view.update(c, eyeOf(c), 1080);
    const now = shown();
    const [cx, cz] = [Math.round((c.position.x - TILE.cx) / TILE.x), Math.round((c.position.z - TILE.cz) / TILE.z)];
    let n = 0;
    for (let iz = cz - 16; iz <= cz + 16; iz++)
      for (let ix = cx - 16; ix <= cx + 16; ix++) {
        const key = `${ix},${iz}`;
        if (town({ ix, iz })) expect(now.has(key), "the town itself is the sim's").toBe(false);
        else if (onScreen(c, ix, iz)) {
          expect(now.has(key), `${key} from ${c.position.toArray()}`).toBe(true);
          n++;
        }
      }
    return { now, n };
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
      // Out of view nothing is drawn: a tile whose bounds lie wholly behind the camera.
      const ahead = c.getWorldDirection(new THREE.Vector3());
      for (const key of now.keys()) {
        const m = middleOf(...(key.split(",").map(Number) as [number, number]));
        const corners = [-1, 1].flatMap((i) => [-1, 1].flatMap((k) => [0, 250].map((y) => new THREE.Vector3(m.x + (i * TILE.x) / 2, y, m.z + (k * TILE.z) / 2).sub(c.position).dot(ahead))));
        expect(Math.max(...corners)).toBeGreaterThan(0);
      }
      expect(now.size).toBeLessThan(330);
    }
  });

  test("REND-50: near tiles come in full within a second, and are simple shapes until then and beyond", () => {
    const c = camera([20000, 100, 20000], [20000, 0, 17000]);
    const first = complete(c).now;
    expect([...first.values()].filter((v) => v === "full").length).toBeLessThanOrEqual(CITY_VIEW.full);
    for (let k = 0; k < 60; k++) view.update(c, eyeOf(c), 1080);
    const now = complete(c).now;
    for (const [key, how] of now) {
      const m = middleOf(...(key.split(",").map(Number) as [number, number]));
      const d = Math.hypot(Math.max(0, Math.abs(m.x - 20000) - TILE.x / 2), 100, Math.max(0, Math.abs(m.z - 20000) - TILE.z / 2));
      if (d < 0.94 * FAR) expect(how, key).toBe("full");
      if (d > FAR) expect(how, key).toBe("simple");
    }
    expect([...now.values()].filter((v) => v === "full").length).toBeGreaterThan(5);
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
    const key = (x: number, z: number, ...v: number[]) => [x, z, ...v].map((n) => Math.round(n * 50)).join(",");
    for (let iz = 2; iz <= 4; iz++)
      for (let ix = -1; ix <= 1; ix++) {
        const m = middleOf(ix, iz);
        const g = view.group.children.find((o) => o.visible && Math.abs(o.position.x - m.x) < 1 && Math.abs(o.position.z - m.z) < 1)!;
        for (const o of g.children as THREE.Mesh[]) {
          const box = (o.geometry.attributes.aBox ?? o.geometry.attributes.aTree) as THREE.InterleavedBufferAttribute;
          const d = box.data.array as Uint32Array;
          const n = box.data.stride;
          const v = new Int32Array(d.buffer);
          for (let i = 0; i < d.length; i += n) {
            // Back to the town it repeats: three tiles south.
            const [x, z] = [v[i]! / 100 + g.position.x, v[i + 1]! / 100 + g.position.z - PERIOD.z];
            if (n === 8) seen.add(key(x, z, (d[i + 2]! & 0xffff) / 100, (d[i + 2]! >>> 16) / 100));
            else trees.add(key(x, z));
          }
        }
      }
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
    const drawn = [...f.tiles.values()].filter((t: Tile) => t.draw === "full").length;
    expect(drawn).toBeGreaterThan(20);
  });
});
