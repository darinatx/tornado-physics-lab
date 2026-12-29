/** Roads as lines and arcs (Spec 24, slice A): the lookup, corners, turning circles, driveways and the paved share. */
import { describe, expect, test } from "vitest";
import { ROAD_CLASSES, ROADS } from "../../src/config/roads";
import { STREETS } from "../../src/config/terrain";
import { ARM, curbDistance, isRoads, pavedShare, pavedWithin, surfaceAt } from "../../src/core/terrain/paving";
import type { Paving } from "../../src/core/terrain/paving";
import { alongLine, cornerOf, DRIVE, layLine, lineLength, nearestOn, PIECE, roadNet, onRoadDrive, roadSurface } from "../../src/core/terrain/roads";
import type { Curve, DriveLine, Point, RoadNet, Step, Stretch } from "../../src/core/terrain/roads";
import { createRng } from "../../src/sim/rng";
import { RoadLayer, roadTexels } from "../../src/render/roads";
import { STREET_COLOR, StreetLayer } from "../../src/render/streets";
import { TownRoads, tileRoads } from "../../src/render/townRoads";
import { TILE } from "../../src/config/towns";
import { glsl } from "../harness/glsl";

const RAD = Math.PI / 180;
const STEPS: Step[] = [{ ahead: 55 }, { turn: -50 * RAD, radius: 60 }, { ahead: 35 }, { turn: 75 * RAD, radius: 45 }, { ahead: 60 }];
const FROM = { x: -120, z: 40 };

/** A road with a bent street off it at `angle` (rad) that ends in a turning circle, and some driveways. */
function piece(angle = 0, drives: DriveLine[] = []): { net: RoadNet; stretches: Stretch[]; corners: NonNullable<ReturnType<typeof cornerOf>>[]; end: Point } {
  const main: Stretch = { curve: { kind: "line", a: { x: FROM.x, z: -300 }, b: { x: FROM.x, z: 300 } }, cls: "collector" };
  const street: Stretch[] = layLine(FROM, angle, STEPS).map((curve) => ({ curve, cls: "local" }));
  const e = alongLine(FROM, angle, STEPS, lineLength(STEPS));
  const circle: Stretch = { curve: { kind: "line", a: e, b: e }, cls: "local", half: ROADS.circle };
  const near = (s: number, side: number) => {
    const p = alongLine(FROM, angle, STEPS, s);
    return { x: p.x - side * 11 * Math.sin(p.heading), z: p.z + side * 11 * Math.cos(p.heading) };
  };
  const L = lineLength(STEPS);
  const corners = [
    ...([1, -1] as const).map((s) => cornerOf(main, street[0]!, STREETS.cornerRadius, near(14, s))!),
    ...([1, -1] as const).map((s) => cornerOf(circle, street[street.length - 1]!, ROADS.circleCorner, near(L - 20, s))!),
  ];
  const stretches = [main, ...street, circle];
  return { net: roadNet(stretches, corners, drives), stretches, corners, end: e };
}

/** Points of a curve 1 cm apart: another way to a distance than the lookup's. */
function points(c: Curve, step = 0.01): Point[] {
  if (c.kind === "line") {
    const n = Math.max(1, Math.ceil(Math.hypot(c.b.x - c.a.x, c.b.z - c.a.z) / step));
    return Array.from({ length: n + 1 }, (_, k) => ({ x: c.a.x + ((c.b.x - c.a.x) * k) / n, z: c.a.z + ((c.b.z - c.a.z) * k) / n }));
  }
  const n = Math.ceil((2 * c.sweep * c.r) / step);
  const m = Math.atan2(c.mid.z, c.mid.x);
  return Array.from({ length: n + 1 }, (_, k) => ({ x: c.c.x + c.r * Math.cos(m + c.sweep * ((2 * k) / n - 1)), z: c.c.z + c.r * Math.sin(m + c.sweep * ((2 * k) / n - 1)) }));
}
const least = (l: readonly Point[], p: Point) => l.reduce((m, q) => Math.min(m, (q.x - p.x) ** 2 + (q.z - p.z) ** 2), Infinity) ** 0.5;

describe("Spec 24 — roads as lines and arcs", () => {
  test("TOWN-09: the pieces of a laid line touch in one direction, and a point along it lies on it", () => {
    const line = layLine(FROM, 0.3, STEPS);
    for (let s = 0; s <= lineLength(STEPS); s += 1.7) {
      const p = alongLine(FROM, 0.3, STEPS, s);
      expect(Math.min(...line.map((c) => Math.hypot(nearestOn(c, p).x - p.x, nearestOn(c, p).z - p.z)))).toBeLessThan(1e-9);
      const q = alongLine(FROM, 0.3, STEPS, s + 0.001);
      expect(Math.atan2(q.z - p.z, q.x - p.x)).toBeCloseTo(p.heading, 3);
    }
    // (A turn is positive from +x toward +z.)
    expect(alongLine(FROM, 0, STEPS, 1e4).heading).toBeCloseTo(25 * RAD, 9);
  });

  test("TOWN-09: the lookup agrees with the exact distance to every piece, at bends, joints, slanted corners and the turning circle", () => {
    for (const angle of [0, 35 * RAD, -28 * RAD]) {
      const { net, stretches, corners, end } = piece(angle);
      const lines = stretches.map((s) => ({ pts: points(s.curve, 0.02), half: s.half ?? ROAD_CLASSES[s.cls].half }));
      const arcs = corners.map((c) => points({ kind: "arc", c: c.c, r: c.r, mid: c.mid, sweep: c.sweep }, 0.02));
      const rng = createRng(5);
      const seen = { near: 0, corner: 0, circle: 0, on: 0 };
      for (let k = 0; k < 2500; k++) {
        // Half of them round the corners and the circle.
        const c = corners[k % corners.length]!.c;
        const p = k % 2 ? { x: c.x + (rng() - 0.5) * 24, z: c.z + (rng() - 0.5) * 24 } : { x: FROM.x + (rng() - 0.15) * 300, z: FROM.z + (rng() - 0.5) * 300 };
        const strips = Math.min(...lines.map((l) => least(l.pts, p) - l.half));
        const arc = Math.min(...arcs.map((a) => least(a, p)));
        const d = curbDistance(net, p.x, p.z);
        // Is it on the ground a corner fills: past its arc, seen from its middle, and not on a street yet?
        const filled = corners.some((q) => {
          const [ux, uz] = [p.x - q.c.x, p.z - q.c.z];
          const l = Math.hypot(ux, uz);
          const [on, side] = [ux * q.mid.x + uz * q.mid.z, Math.abs(uz * q.mid.x - ux * q.mid.z)];
          return l > q.r && on > l * Math.cos(q.sweep) && on * Math.cos(q.sweep) + side * Math.sin(q.sweep) < q.r + 1; // (A circle's curb bends away.)
        });
        if (strips > 0 && !filled) {
          const exact = Math.min(strips, arc);
          if (exact > ROADS.reach) {
            expect(d).toBeGreaterThan(ROADS.reach);
            continue;
          }
          expect(Math.abs(d - exact)).toBeLessThan(1e-3);
          seen.near++;
          if (arc < strips - 0.01) seen.corner++;
          if (Math.hypot(p.x - end.x, p.z - end.z) < ROADS.circle + 5) seen.circle++;
        } else {
          expect(d).toBeLessThanOrEqual(1e-3);
          if (filled && strips > 0) expect(Math.abs(d + arc)).toBeLessThan(1e-3);
          seen.on++;
        }
      }
      expect(seen.near).toBeGreaterThan(600);
      expect(seen.corner).toBeGreaterThan(40);
      expect(seen.circle).toBeGreaterThan(40);
      expect(seen.on).toBeGreaterThan(300);
    }
  });

  test("TOWN-09: no gutter or curb runs across a street where roads meet", () => {
    const { net, end } = piece(35 * RAD);
    // Down the middle and a meter and a half beside it, from the main road's far lane to the circle's middle: asphalt all the way.
    for (const off of [-1.5, 0, 1.5])
      for (let s = -3; s < lineLength(STEPS); s += 0.1) {
        const p = alongLine(FROM, 35 * RAD, STEPS, s);
        expect(roadSurface(net, p.x - off * Math.sin(p.heading), p.z + off * Math.cos(p.heading))).toBe("asphalt");
      }
    expect(roadSurface(net, end.x, end.z)).toBe("asphalt");
    // Along each corner, 2 m inside its arc, too.
    for (let z = -300; z < 300; z += 0.1) expect(roadSurface(net, FROM.x + 4, z)).toBe("asphalt");
  });

  test("TOWN-09: at a right angle it is today's grid, to the surface", () => {
    const [bx, bz] = [200, 110];
    const arms = new Uint8Array(9);
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) arms[i + 3 * j] = (j > 0 ? ARM.north : 0) | (j < 2 ? ARM.south : 0) | (i < 2 ? ARM.east : 0) | (i > 0 ? ARM.west : 0);
    const grid: Paving = { x0: -bx, z0: -bz, blockX: bx, blockZ: bz, nx: 2, nz: 2, lotStart: 8, lotWidth: 23, lots: 8, arms, drives: new Float32Array(4 * 2 * 8 * 4), stalls: new Float32Array(32), blockLots: new Float32Array(16) };
    const ns: Stretch = { curve: { kind: "line", a: { x: 0, z: -bz }, b: { x: 0, z: bz } }, cls: "local" };
    const ew: Stretch = { curve: { kind: "line", a: { x: -bx, z: 0 }, b: { x: bx, z: 0 } }, cls: "local" };
    const net = roadNet([ns, ew], [1, -1].flatMap((a) => [1, -1].map((b) => cornerOf(ns, ew, STREETS.cornerRadius, { x: 12 * a, z: 12 * b })!)), []);
    expect(isRoads(net)).toBe(true);
    expect(isRoads(grid)).toBe(false);
    let n = 0;
    for (let x = -40; x <= 40; x += 0.37)
      for (let z = -40; z <= 40; z += 0.37) {
        const d = curbDistance(grid, x, z);
        expect(surfaceAt(net, x, z)).toBe(surfaceAt(grid, x, z));
        // (The grid's distance stops at the corner radius.)
        if (d < -STREETS.gutter || d >= STREETS.cornerRadius) continue;
        expect(curbDistance(net, x, z)).toBeCloseTo(d, 9);
        n++;
      }
    expect(n).toBeGreaterThan(5000);
  });

  test("TOWN-03: a driveway runs from its whole door to the curb at any angle, on a bend and at the circle", () => {
    const street = (s: number, side: number, out: number, turn: number): DriveLine => {
      const p = alongLine(FROM, 0, STEPS, s);
      const n = { x: -side * Math.sin(p.heading), z: side * Math.cos(p.heading) };
      const [co, si] = [Math.cos(turn), Math.sin(turn)];
      return { x: p.x + out * n.x, z: p.z + out * n.z, dx: -(n.x * co - n.z * si), dz: -(n.x * si + n.z * co), half: 2.7 };
    };
    const L = lineLength(STEPS);
    const lines = [street(30, 1, 15, 0), street(80, 1, 15, 0.05), street(80, -1, 15, -0.05), street(150, 1, 16, 0.4), street(190, -1, 15, 0), street(L + 26, 1, 0, -Math.PI / 2 + 0.05), { ...street(60, -1, 14, 0), half: 0.6 }];
    const { net } = piece(0, lines);
    lines.forEach((v, k) => {
      const len = net.drives[DRIVE * k + 4]!;
      const flare = v.half < 1 ? 0 : STREETS.flare;
      for (const e of [-1, -0.5, 0, 0.5, 1]) {
        // From the door on it is paved without a gap, until the street.
        let last = "drive";
        for (let s = 0.01; s < len; s += 0.05) {
          const w = e * (v.half - 0.01);
          const t = surfaceAt(net, v.x + s * v.dx - w * v.dz, v.z + s * v.dz + w * v.dx);
          expect(["drive", "gutter", "asphalt"]).toContain(t);
          if (last !== "drive") expect(t).not.toBe("drive");
          last = t!;
        }
        expect(last).not.toBe("drive");
      }
      // It widens at the curb, whichever way that runs, and not at the door; a walk doesn't.
      const at = (s: number, w: number) => surfaceAt(net, v.x + s * v.dx - w * v.dz, v.z + s * v.dz + w * v.dx);
      expect(at(1, v.half + 0.1)).toBeNull();
      expect(at(-0.1, 0)).toBeNull();
      for (const side of [-1, 1]) {
        let s = 1;
        while (curbDistance(net, v.x + s * v.dx - side * v.half * v.dz, v.z + s * v.dz + side * v.half * v.dx) > 0.2) s += 0.01;
        expect(at(s, side * (v.half + 0.6 * flare))).toBe("drive");
        expect(at(s, side * (v.half + flare + 0.15))).not.toBe("drive");
      }
    });
  });

  test("TOWN-46: a front walk runs from its door to the street or along the wall to the drive, at any angle, and nowhere else", () => {
    for (const angle of [0, 35 * RAD, 137 * RAD])
      for (const off of [4, -4.5])
        for (const straight of [true, false]) {
          const p = alongLine(FROM, angle, STEPS, 40);
          const n = { x: -Math.sin(p.heading), z: Math.cos(p.heading) };
          const d: DriveLine = { x: p.x + 15 * n.x, z: p.z + 15 * n.z, dx: -n.x, dz: -n.z, half: 1.6, walk: { off, straight } };
          const { net } = piece(angle, [d]);
          // `s` out from the wall, `v` left of the drive's middle.
          const at = (s: number, v: number) => roadSurface(net, d.x + s * d.dx + v * d.dz, d.z + s * d.dz - v * d.dx);
          const side = Math.sign(off);
          for (let s = 0.05; s < 15; s += 0.1) {
            const door = at(s, off);
            if (straight || s < 2.4) expect(door).not.toBeNull();
            else if (s < 10) expect(door).toBeNull();
            expect(at(s, off + 0.55 * side) === null).toBe(door === null);
            if (s < 10) expect(at(s, off + 0.65 * side)).toBeNull();
            // The bed between the drive and the way out of the door, and the walk across it.
            if (s < 10) expect(at(s, (side * 1.6 + off - side * 0.6) / 2) !== null, `${angle} ${off} ${straight} ${s}`).toBe(!straight && s > ROADS.walkBed && s < 2.4);
          }
          expect(onRoadDrive(net, d.x + 1 * d.dx + (off + side) * d.dz, d.z + 1 * d.dz - (off + side) * d.dx, 0.3)).toBe(false);
          expect(onRoadDrive(net, d.x + 1 * d.dx + (off + side) * d.dz, d.z + 1 * d.dz - (off + side) * d.dx, 0.5)).toBe(true);
        }
  });

  test("TOWN-10: the paved share of the roughness field's cells is the area counted point by point, at any angle", () => {
    for (const angle of [0, 35 * RAD, -28 * RAD]) {
      const drives = [20, 60, 100, 140].flatMap((s) =>
        [1, -1].map((side): DriveLine => {
          const p = alongLine(FROM, angle, STEPS, s);
          const n = { x: -side * Math.sin(p.heading), z: side * Math.cos(p.heading) };
          return { x: p.x + 15 * n.x, z: p.z + 15 * n.z, dx: -n.x, dz: -n.z, half: 2.7, walk: { off: -5, straight: side > 0 } };
        }),
      );
      const { net } = piece(angle, drives);
      for (const [cell, off] of [[25, 0], [50, 13]] as const) {
        const g = { cell, originX: -400 + off, originZ: -400 + off, nx: 800 / cell, nz: 800 / cell };
        const share = pavedShare(net, g);
        const sum = share.reduce((a, v) => a + v, 0) * cell * cell;
        let area = 0;
        const counted = new Float64Array(share.length);
        const h = 0.5;
        for (let x = g.originX - cell / 2 + h / 2; x < g.originX + (g.nx - 0.5) * cell; x += h)
          for (let z = g.originZ - cell / 2 + h / 2; z < g.originZ + (g.nz - 0.5) * cell; z += h)
            if (surfaceAt(net, x, z)) {
              area += h * h;
              counted[Math.round((x - g.originX) / cell) + Math.round((z - g.originZ) / cell) * g.nx]! += (h * h) / (cell * cell);
            }
        expect(area).toBeGreaterThan(8000);
        expect(Math.abs(sum / area - 1)).toBeLessThan(0.03);
        share.forEach((v, q) => expect(Math.abs(v - counted[q]!)).toBeLessThan(0.03));
      }
    }
  });

  test("TOWN-09: what stands clear of the pavement is told by a margin", () => {
    const { net } = piece(0, [{ x: -60, z: 25, dx: 0, dz: 1, half: 2 }]);
    const p = alongLine(FROM, 0, STEPS, 40);
    const edge = STREETS.half + STREETS.curb;
    expect(pavedWithin(net, p.x, p.z + edge + 0.99, 1)).toBe(true);
    expect(pavedWithin(net, p.x, p.z + edge + 1.01, 1)).toBe(false);
    expect(pavedWithin(net, -60 + 2.9, 27, 1)).toBe(true);
    expect(pavedWithin(net, -60 + 3.1, 27, 1)).toBe(false);
    expect(pavedWithin(net, 5000, 5000, 3)).toBe(false);
  });
});

describe("Spec 06 — drawing roads as lines and arcs", () => {
  test("REND-49: the ground material reads the very lists the sim looks roads up in, and its shader has the same numbers", () => {
    const { net } = piece(0, [{ x: -60, z: 25, dx: 0, dz: 1, half: 2 }]);
    const t = roadTexels(net);
    const curbs = Object.values(ROAD_CLASSES).map((c) => (c.curb ? 1 : 0));
    // Its pieces as they are, but for the class, of which the shader needs only whether it has a curb.
    // (In rows that a texture has room for: the rest of the last row is empty.)
    expect(t.pieces.length).toBeGreaterThanOrEqual(net.pieces.length);
    expect(t.pieces.slice(net.pieces.length).every((v) => v === 0)).toBe(true);
    net.pieces.forEach((v, q) => expect(t.pieces[q]).toBe(q % PIECE === 1 ? curbs[v] : Math.fround(v)));
    expect([...t.drives.slice(0, net.drives.length)]).toEqual([...Float32Array.from(net.drives)]);
    for (let k = 0; k < net.nx * net.nz; k++) expect([...t.cells.subarray(4 * k, 4 * k + 3)]).toEqual([...net.cells.subarray(3 * k, 3 * k + 3)]);
    expect([...t.list.subarray(0, net.list.length)]).toEqual([...net.list]);
    // A texture's entries stay whole: no list is longer than a 32-bit number counts exactly.
    expect(net.list.length).toBeLessThan(2 ** 24);
    const layer = new RoadLayer();
    layer.set(net);
    expect(layer.uniforms.roadOn.value).toBe(1);
    expect(layer.uniforms.roadGrid.value.toArray()).toEqual([net.x0, net.z0, net.nx, net.nz]);
    layer.set(null);
    expect(layer.uniforms.roadOn.value).toBe(0);
  });

  describe("from any height and distance", () => {
    /** One tile (its first corner at 0, 0): a main road along x, a street that bends into it, and a country road across it, as the graphics card has them. */
    const main = { id: "arterial", half: ROAD_CLASSES.arterial.half } as const;
    const Z = 401;
    const across: Stretch = { curve: { kind: "line", a: { x: 500, z: -40 }, b: { x: 500, z: TILE + 40 } }, cls: "local" };
    const road: Stretch = { curve: { kind: "line", a: { x: -40, z: Z }, b: { x: TILE + 40, z: Z } }, cls: main.id };
    const country: Stretch = { curve: { kind: "line", a: { x: 250, z: -40 }, b: { x: 250, z: TILE + 40 } }, cls: "country" };
    const corners = [-1, 1].flatMap((i) => [-1, 1].map((j) => cornerOf(road, across, STREETS.cornerRadius, { x: 500 + 12 * i, z: Z + 16 * j })!));
    const net = roadNet([road, across, country], corners, []);
    const draw = (() => {
      const tables = { tileTable: { w: 1, data: new Float32Array(0) }, tileRows: { w: 1, data: new Float32Array(0) } };
      const roads = new TownRoads({ x0: 0, z0: 0, n: 1 }, (tex, x, y, w, _h, data) => {
        const { width } = tex.image as { width: number };
        const t = tex === roads.uniforms.tileTable.value ? tables.tileTable : tables.tileRows;
        t.w = width;
        if (t.data.length < 4 * (y * width + x) + data.length) t.data = Float32Array.from({ length: 4 * (y * width + x) + data.length }, (_, k) => t.data[k] ?? 0);
        for (let k = 0; k < data.length / 4; k++) t.data.set(data.subarray(4 * k, 4 * k + 4), 4 * ((y + Math.floor(k / w)) * width + x + (k % w)));
      });
      roads.put(0, 0, tileRoads(net, 0, 0));
      const shader = glsl(StreetLayer.glslHead + TownRoads.glslHead, {
        values: { tileTable: "tileTable" as never, tileRows: "tileRows" as never, tileGrid: [0, 0, 1], streetGrid: [0, 0, 1, 1], streetSize: [1, 1, 1, 0], streetLot: 1, streetPark: [0, 0, 0, 0], streetArms: 0, streetDrives: 0, streetStalls: 0 },
        texelFetch: (t, [x, y]) => { const { w, data } = tables[t as never as "tileRows"]; const k = 4 * (y! * w + x!); return [...data.subarray(k, k + 4)]; },
      });
      return (x: number, z: number, foot: Foot) => shader("tileSurface", [x, z], foot, 0) as number[];
    })();
    type Foot = [[number, number], [number, number]];
    /** A pixel's two sides on the ground, `h` m below the eye and `far` m ahead of it along `way` (rad from +x), in a picture of 1080 lines. */
    const seen = (h: number, far: number, way: number): Foot => {
      const a = (50 * RAD) / 1080;
      const [c, s] = [Math.cos(way), Math.sin(way)];
      const [side, long] = [a * Math.hypot(h, far), (a * (h * h + far * far)) / h];
      return [[-side * s, side * c], [long * c, long * s]];
    };
    /** What there really is in the pixel: how much of it is paved, and how much of that is concrete. */
    const truth = (x: number, z: number, [u, v]: Foot) => {
      let [paved, pale] = [0, 0];
      const N = 24;
      for (let i = 0; i < N; i++)
        for (let j = 0; j < N; j++) {
          const [a, b] = [(i + 0.5) / N - 0.5, (j + 0.5) / N - 0.5];
          const s = roadSurface(net, x + a * u[0] + b * v[0], z + a * u[1] + b * v[1]);
          if (s) paved++;
          if (s && s !== "asphalt") pale++;
        }
      return { paved: paved / N ** 2, pale: paved ? pale / paved : 0 };
    };

    test("REND-49: looking along a road from 5 m up, it is a road as far as one sees, and its edge as sharp", () => {
      for (const far of [30, 100, 300, 1000, 3000]) {
        const foot = seen(5, far, 0);
        for (const [x, off] of [[100, 0], [400, 5], [650, -5]] as const) expect(draw(x, Z + off, foot)[3]).toBeGreaterThan(0.97);
        // (Two meters and a pixel off its curb it is grass, but for what crosses it.)
        for (const side of [-1, 1]) expect(draw(120, Z + side * (main.half + 2 + 2 * foot[0][1]), foot)[3]).toBeLessThan(0.05);
      }
    });

    test("REND-49: a crossing has the road's asphalt all over, from near and far", () => {
      const grey = (c: number[]) => (c[0]! - STREET_COLOR.asphalt[0]) / (STREET_COLOR.concrete[0] - STREET_COLOR.asphalt[0]);
      for (const [h, far] of [[5, 40], [5, 120], [5, 250], [5, 600], [60, 400], [1500, 1500]] as const)
        for (const way of [0, 90 * RAD, 30 * RAD])
          for (const [dx, dz] of [[0, 0], [3, 7], [-3, -7], [6, 7.5], [-6, -7.5]] as const) {
            const foot = seen(h, far, way);
            const t = truth(500 + dx, Z + dz, foot);
            const c = draw(500 + dx, Z + dz, foot);
            // (0.35: the shade of roads too far away to be told apart.)
            if (t.paved > 0.5) expect(grey(c), `${h} m up, ${far} m off, ${way.toFixed(1)}, at ${dx}, ${dz}`).toBeLessThan(Math.max(t.pale + 0.2, 0.36));
          }
    });

    test("REND-49: what is drawn covers a pixel as much as the roads in it do", () => {
      const rng = createRng(5);
      const off: number[] = [];
      const lean: number[] = [];
      for (let k = 0; k < 600; k++) {
        const h = 3 * 300 ** rng();
        const foot = seen(h, h * 60 ** rng(), Math.floor(4 * rng()) * 90 * RAD + (k % 2 ? 0 : 0.3));
        // (Near the roads, where there is something to see; away from the tile's edges, since this town has one tile.)
        const [x, z] = k % 3 ? [150 + 500 * rng(), Z + 40 * (rng() - 0.5)] : [500 + 40 * (rng() - 0.5), 150 + 500 * rng()];
        const d = draw(x, z, foot)[3]! - truth(x, z, foot).paved;
        off.push(Math.abs(d));
        lean.push(d);
      }
      off.sort((a, b) => a - b);
      const mean = (l: number[]) => l.reduce((s, v) => s + v, 0) / l.length;
      expect(mean(off)).toBeLessThan(0.05);
      expect(off[540]).toBeLessThan(0.15);
      expect(Math.abs(mean(lean))).toBeLessThan(0.02);
    });
  });
});
