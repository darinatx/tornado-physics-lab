/** Spec 24, Where town meets country: one ground for the picture, the wind and the storm's marks (TOWN-61), and what it looks like at a town's edge (TOWN-62 to 65). */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { COVER_OF_GROUND, GROUND, GROUND_N as N } from "../../src/config/groundKinds";
import { TERRAIN } from "../../src/config/terrain";
import { TILE } from "../../src/config/towns";
import type { TownType } from "../../src/config/towns";
import { coverAt } from "../../src/core/terrain/roughness";
import type { RoughnessBuilder } from "../../src/core/terrain/roughness";
import type { TornadoState } from "../../src/core/wind/types";
import { groundColor, groundColors } from "../../src/render/groundLook";
import { handTownOf } from "../../src/render/handGround";
import { FIRST_NEAR, HALF_FAR, HandLand } from "../../src/render/handLand";
import { groundFragment } from "../../src/render/ground";
import { draws } from "../../src/sim/towns/draws";
import { builtUp } from "../../src/sim/towns/fields";
import { planTown } from "../../src/sim/towns/plan";
import { layTile } from "../../src/sim/towns/tile";
import { groundByte, kindOf, POINT } from "../../src/sim/towns/tileGround";
import { townTiles } from "../../src/sim/towns/townTiles";
import { WholeTown } from "../../src/sim/towns/whole";
import { TownWindow } from "../../src/sim/towns/window";
import { createWorld } from "../../src/sim/world";
import type { World } from "../../src/sim/world";
import { coverOf } from "../../src/sim/mixedTown";
import { bareSides, oklab } from "../harness/townEdge";
import { baseState } from "../helpers";

const TYPES = ["rural", "small", "medium", "large", "major"] as const;
/** Some tiles of three towns of each type where built-up land meets open land, and some with open land alone. */
const TOWNS = TYPES.flatMap((type) =>
  [1, 2, 3].map((no) => {
    const p = planTown(type, no);
    const t = townTiles(p);
    const [edge, open]: [number[], number[]] = [[], []];
    for (let k = 0; k < t.nx ** 2; k++) {
      const own = Array.from({ length: p.q ** 2 }, (_, c) => builtUp(p.use[(Math.floor(k / t.nx) * p.q + Math.floor(c / p.q)) * p.n + (k % t.nx) * p.q + (c % p.q)]!));
      if (own.every((b) => !b)) open.push(k);
      else if (own.some((b) => !b)) edge.push(k);
    }
    const some = (of: number[], count: number) => Array.from({ length: Math.min(count, of.length) }, (_, k) => of[Math.floor(((k + 0.5) * of.length) / Math.min(count, of.length))]!).map((k) => ({ i: k % t.nx, j: Math.floor(k / t.nx), tile: layTile(t, k % t.nx, Math.floor(k / t.nx)) }));
    return { name: `${type} ${no}`, type: type as TownType, p, t, edge: some(edge, 16), open: some(open, 12) };
  }),
);

describe("Spec 24 — one ground for all", () => {
  test("TOWN-61: at 2,000 places the marks' cover is what the tile's map has there, or pavement, and it is drawn in that kind's color", () => {
    for (const type of TYPES) {
      const w = new WholeTown(`${type}:2`);
      const r = draws(61, 1);
      const m = w.middle;
      const seen = new Set<string>();
      let paved = 0;
      for (let k = 0; k < 40; k++) {
        const { i, j } = w.at(m.x + r.in(-6000, 6000), m.z + r.in(-6000, 6000));
        if (w.key(i, j) < 0) continue;
        const g = w.tile(i, j).ground!;
        const full = groundColors(g)[0]!;
        for (let q = 0; q < 50; q++) {
          const [a, b] = [r.int(0, N - 1), r.int(0, N - 1)];
          const [x, z] = [w.x0 + i * TILE + (a + r.in(0.02, 0.98)) * POINT, w.z0 + j * TILE + (b + r.in(0.02, 0.98)) * POINT];
          const byte = g[b * N + a]!;
          const c = coverAt(w.cover, x, z);
          if (c === "pavement") paved++;
          else {
            expect(c, `${type}, tile ${i}, ${j}`).toBe(COVER_OF_GROUND[kindOf(byte)]);
            seen.add(c);
          }
          const color = new THREE.Color().setRGB(...(groundColor(byte).slice(0, 3) as [number, number, number]), THREE.LinearSRGBColorSpace).convertLinearToSRGB();
          [color.r, color.g, color.b].forEach((v, n) => expect(Math.abs(full[4 * (b * N + a) + n]! - 255 * v)).toBeLessThan(0.6));
        }
      }
      expect(paved, type).toBeGreaterThan(5);
      expect(seen.size, type).toBeGreaterThanOrEqual(6);
      // Past the plan's edge: farmland.
      expect(coverAt(w.cover, w.x0 - 50, w.z0 + 300)).toBe("farmland");
    }
  });

  test("TOWN-61, TERR-34: the roughness's cover at a node is the mean of the ground in its cell, streets by their share, in whichever window", () => {
    const w = new WholeTown("small:1");
    const bare = { buildings: [], blocks: [], tiles: [], trees: null } as unknown as World;
    // (From the town's middle to its edge: a window here, and one that has gone on by more than a tile.)
    const at = (x: number): { b: RoughnessBuilder } => {
      const win = new TownWindow(w, bare);
      win.follow(baseState({ center: { x: w.middle.x + x, z: w.middle.z + 1500 }, velocity: { x: 12, z: 0 }, vMax: 70, rMax: 150 }) as TornadoState);
      return { b: (win as unknown as { now: { builder: RoughnessBuilder } }).now.builder };
    };
    const [one, two] = [at(0), at(1000)];
    const cell = TERRAIN.cell;
    const plain = { ...w.cover, paving: undefined };
    const r = draws(61, 2);
    let both = 0;
    for (let k = 0; k < 400; k++) {
      const { originX, originZ, nx, nz } = one.b.grid;
      const [i, j] = [r.int(60, nx - 60), r.int(60, nz - 60)];
      const [x, z] = [originX + i * cell, originZ + j * cell];
      const S = 40;
      let [ln, street] = [0, 0];
      for (let v = 0; v < S; v++)
        for (let u = 0; u < S; u++) {
          const [px, pz] = [x + ((u + 0.5) / S - 0.5) * cell, z + ((v + 0.5) / S - 0.5) * cell];
          ln += Math.log(TERRAIN.z0Cover[coverAt(plain, px, pz)]) / S ** 2;
          street += Number(coverAt(w.cover, px, pz) === "pavement") / S ** 2;
        }
      const want = ln + street * (Math.log(TERRAIN.z0Cover.pavement) - ln);
      const got = one.b.baseCover[j * nx + i]!;
      // (The paved share is sampled more coarsely: Spec 17, TERR-29.)
      expect(Math.abs(got - want), `node ${i}, ${j}, paved ${street}`).toBeLessThan(0.04 + (street > 0 ? 0.35 : 0));
      const g = two.b.grid;
      const [a, b] = [Math.round((x - g.originX) / cell), Math.round((z - g.originZ) / cell)];
      if (a < 1 || b < 1 || a >= g.nx - 1 || b >= g.nz - 1) continue;
      both++;
      expect(two.b.baseCover[b * g.nx + a]).toBe(got);
    }
    expect(both).toBeGreaterThan(200);
  });

  test("TERR-34: open country comes to z₀ 0.02 to 0.04 m, farmland's own", () => {
    for (const { name, open } of TOWNS) {
      let [ln, n] = [0, 0];
      for (const { tile } of open) for (const b of tile.ground!) [ln, n] = [ln + Math.log(TERRAIN.z0Cover[COVER_OF_GROUND[kindOf(b)]!]), n + 1];
      expect(Math.exp(ln / n), name).toBeGreaterThan(0.02);
      expect(Math.exp(ln / n), name).toBeLessThan(0.04);
    }
  });
});

describe("Spec 24 — the edge of a town", () => {
  test("TOWN-62: no cover changes along the plan's squares without a lot, a road or a field's line there; a town laid by squares is found out", () => {
    for (const { name, p, t, edge } of TOWNS) for (const { i, j, tile } of edge) expect(bareSides(p, t, i, j, tile), `${name} tile ${i}, ${j}`).toBeLessThan(10);
    // As it was: lawn on every piece that is built up, a field on every other.
    const { p, t, edge } = TOWNS.find((o) => o.name === "small 1")!;
    const found = edge.map(({ i, j, tile }) => {
      const cell = N / p.q;
      const ground = Uint8Array.from({ length: N * N }, (_, k) => groundByte(builtUp(p.use[(j * p.q + Math.floor(k / N / cell)) * p.n + i * p.q + Math.floor((k % N) / cell)]!) ? GROUND.mowed : GROUND.wheat, 3));
      return bareSides(p, t, i, j, { ...tile, ground });
    });
    expect(Math.max(...found)).toBeGreaterThan(60);
  });

  test("TOWN-63: small fields, rough grass and pasture near the last homes, whole fields and crops out in the country", () => {
    for (const type of TYPES) {
      const size: Record<"near" | "far", [number, number]> = { near: [0, 0], far: [0, 0] };
      const kinds = { near: new Float64Array(7), far: new Float64Array(7) };
      for (const { p, t } of TOWNS.filter((o) => o.type === type))
        for (let k = 0; k < t.nx ** 2; k += type === "rural" || type === "small" ? 1 : 7) {
          const [i, j] = [k % t.nx, Math.floor(k / t.nx)];
          for (const f of t.land!.fields(i, j).fields) {
            const [x, z] = [p.x0 + i * TILE + (f.x0 + f.x1) / 2, p.z0 + j * TILE + (f.z0 + f.z1) / 2];
            const d = t.land!.fromTown(x, z, 1500);
            const ring = d > 0 && d < 260 ? "near" : d >= 1500 ? "far" : null;
            if (!ring) continue;
            const ha = ((f.x1 - f.x0) * (f.z1 - f.z0)) / 1e4;
            size[ring][0] += ha;
            size[ring][1]++;
            kinds[ring][f.kind]! += ha;
          }
        }
      const mean = (r: "near" | "far") => size[r][0] / size[r][1];
      expect(size.near[1], type).toBeGreaterThan(20);
      expect(mean("near"), type).toBeLessThan(mean("far") / 3);
      const share = (r: "near" | "far", of: number[]) => of.reduce((s, k) => s + kinds[r][k]!, 0) / size[r][0];
      expect(share("near", [GROUND.rough, GROUND.pasture]), type).toBeGreaterThan(0.45);
      const crops = share("far", [GROUND.hay, GROUND.wheat, GROUND.rows, GROUND.bare]);
      expect(crops, type).toBeGreaterThan(0.25);
      expect(crops, type).toBeLessThan(0.85);
    }
  });

  test("TOWN-64: mowed land has no bright rim: beside it the color changes by 0.06 on average and by 0.19 at most", () => {
    const lab = Array.from({ length: 256 }, (_, b) => oklab(groundColor(b).slice(0, 3) as [number, number, number]));
    const step = (a: number, b: number) => Math.hypot(...[0, 1, 2].map((c) => lab[a]![c]! - lab[b]![c]!));
    for (const type of TYPES) {
      let [sum, n, most] = [0, 0, 0];
      for (const { edge } of TOWNS.filter((o) => o.type === type))
        for (const { tile } of edge) {
          const g = tile.ground!;
          for (let k = 0; k < N * N - N; k++)
            for (const q of k % N === N - 1 ? [k + N] : [k + 1, k + N]) {
              if ((kindOf(g[k]!) === GROUND.mowed) === (kindOf(g[q]!) === GROUND.mowed)) continue;
              const d = step(g[k]!, g[q]!);
              [sum, n, most] = [sum + d, n + 1, Math.max(most, d)];
            }
        }
      expect(n, type).toBeGreaterThan(200);
      expect(sum / n, type).toBeLessThan(0.06);
      expect(most, type).toBeLessThan(0.19);
    }
    // (A bright lawn against a dark field, as it was, is found out.)
    expect(Math.hypot(...[0, 1, 2].map((c) => oklab([0.13, 0.27, 0.06])[c]! - oklab([0.035, 0.045, 0.02])[c]!))).toBeGreaterThan(0.19);
  });
});

describe("Spec 24 — the two hand-made towns", () => {
  test("TOWN-65: the sim's cover is what it was; in the picture yards are mowed and rows and groves stand on uncut grass", () => {
    for (const town of ["mixed", "houses"] as const) {
      const w = createWorld(1, true, undefined, undefined, undefined, undefined, town);
      const cover = coverOf(town, 1, w.paving);
      expect(cover.land ?? cover.laid).toBeUndefined();
      expect(new Set([cover.base, ...cover.rects.map((o) => o.kind)])).toEqual(new Set(town === "mixed" ? ["farmland", "lawn", "pavement"] : ["farmland", "lawn"]));
      const land = new HandLand(handTownOf(w.buildings as never, w.blocks, w.trees!.specs));
      const near = new Map<string, Uint8Array>();
      const kindAt = (x: number, z: number): number | null => {
        const [i, j] = [Math.floor(x / TILE) + HALF_FAR, Math.floor(z / TILE) + HALF_FAR];
        if (Math.min(i, j) < FIRST_NEAR || Math.max(i, j) >= FIRST_NEAR + 12) return null;
        const key = `${i} ${j}`;
        const g = near.get(key) ?? near.set(key, land.tile(i, j)).get(key)!;
        return kindOf(g[Math.floor((z - (j - HALF_FAR) * TILE) / POINT) * N + Math.floor((x - (i - HALF_FAR) * TILE) / POINT)]!);
      };
      const yards = w.buildings.filter((_, k) => k % 9 === 0).map((h) => kindAt(h.x, h.z));
      expect(yards.every((k) => k === GROUND.mowed), town).toBe(true);
      const country = w.trees!.specs.filter((t, k) => (t.setting === "belt" || t.setting === "grove") && k % 3 === 0);
      expect(country.length, town).toBeGreaterThan(100);
      const on = country.map((t) => kindAt(t.x, t.z)).filter((k) => k !== null);
      expect(on.filter((k) => k === GROUND.rough).length / on.length, town).toBeGreaterThan(0.98);
    }
  });

  test("TOWN-65: no look of the ground asks for more than 16 textures", () => {
    const counts = (["town", "hand", "whole"] as const).map((part) => {
      const text = groundFragment(part, THREE.ShaderLib.lambert.fragmentShader);
      const names = new Set([...text.matchAll(/uniform (?:highp |mediump )?[iu]?sampler2D (\w+)/g)].map((m) => m[1]!));
      // (One that is only declared takes no room; three's own for the pattern does.)
      return [...names].filter((n) => text.split(new RegExp(`\\b${n}\\b`)).length > 2).length + Number(text.includes("#include <map_fragment>"));
    });
    for (const n of counts) {
      expect(n).toBeGreaterThan(6);
      expect(n).toBeLessThanOrEqual(16);
    }
  });
});
