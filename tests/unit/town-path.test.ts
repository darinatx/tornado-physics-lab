/** Spec 24, Slice F: the town's map, the tornado's path on it and what a hand does there. */
import { describe, expect, test } from "vitest";
import { PRESETS } from "../../src/config/presets";
import { SIM_DEFAULTS } from "../../src/config/sim";
import { MAP_COLORS, MAP_LAND, TOWN_MAP } from "../../src/config/townMap";
import type { MapLand } from "../../src/config/townMap";
import { PATH, SKYLINE, TILE, TOWN_TYPES, USE } from "../../src/config/towns";
import { headingDir, pathBetween, pathLength, pathSpan, placeAt } from "../../src/core/storm/path";
import { driftVelocity } from "../../src/core/storm/steering";
import { damageEdges } from "../../src/sim/damageWidth";
import { createSim } from "../../src/sim/loop";
import { tileMap, townMap } from "../../src/sim/towns/mapData";
import { downtownOf } from "../../src/sim/towns/downtown";
import { skylineOf } from "../../src/sim/towns/skyline";
import { idFor, originOf, partsOf, townOf } from "../../src/sim/towns/townId";
import type { GeneratedId } from "../../src/sim/towns/townId";
import { WholeTown, wholeTown } from "../../src/sim/towns/whole";
import { defaultParams } from "../../src/sim/types";
import { landKind } from "../../src/ui/map/draw";
import { MapGestures } from "../../src/ui/map/gestures";
import type { MapAct, PathPart } from "../../src/ui/map/gestures";
import { cutBack, factsOf, matureOf, partAt, pathLine, pulled, stations, within } from "../../src/ui/map/path";
import { fitted, slid, toPage, toTown, zoomed } from "../../src/ui/map/view";

const paramsOf = (k: number, more = {}) => ({ ...defaultParams(), ...PRESETS[k]!.params, ...more });
const off = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

describe("Spec 24 — the tornado's path on the town's map", () => {
  test("TOWN-27: the path on the map starts and ends where the storm does, for every preset, at every direction and from the shortest to the longest", () => {
    for (let k = 0; k < PRESETS.length; k++)
      for (const length of [PATH.least, 5000, 12_000, PATH.most])
        for (const heading of [0, 60, 135, 250.5]) {
          const p = paramsOf(k, { heading });
          p.tMature = matureOf(length, p);
          // The storm as the sim moves it: step by step, with its drift.
          const d = headingDir(heading);
          const life = p.tUp + p.tMature + p.tRope;
          let at = { x: 0, z: 0 };
          const dt = 0.05;
          for (let t = 0; t < life - 1e-9; t += dt) {
            const v = driftVelocity(t, p, d, p.translationSpeed);
            at = { x: at.x + (d.x * p.translationSpeed + v.x) * dt, z: at.z + (d.z * p.translationSpeed + v.z) * dt };
          }
          const say = `${PRESETS[k]!.name}, ${length} m, ${heading}°`;
          expect(off(at, pathSpan(heading, p)), say).toBeLessThan(5);
          expect(off(placeAt(life, heading, p), pathSpan(heading, p)), say).toBeLessThan(5);
          expect(pathLength(p), say).toBeLessThanOrEqual(PATH.most);
          const back = pathBetween(pathSpan(heading, p), p);
          expect(back.length, say).toBeCloseTo(pathLength(p), 3);
          expect(Math.abs(((back.heading - heading + 540) % 360) - 180), say).toBeLessThan(1e-3);
        }
  });

  test("TOWN-27: the sim starts its tornado where the map puts it, moves it by as much as it was dragged, and brings back the first path", () => {
    const params = paramsOf(5, { heading: 60 });
    const base: GeneratedId = "medium:3";
    const land = townMap(wholeTown(base));
    const sim = createSim({ town: base, track: "storm" }, SIM_DEFAULTS.seed, params);
    // (In the town's coordinates.)
    const here = () => {
      const [c, o] = [sim.snapshot.tornado.center, originOf(sim.town)];
      return { x: c.x + o.x, z: c.z + o.z };
    };
    const first = pathLine(land, params, null);
    expect(off(here(), first.start)).toBeLessThan(1e-6);
    for (const [x, z] of [[1500, -900], [-7000, 12_000], [0, 400]] as const) {
      const middle = { x: first.middle.x + x, z: first.middle.z + z };
      const id = idFor(base, middle);
      const o = originOf(id);
      sim.reset(undefined, id, { x: middle.x - o.x, z: middle.z - o.z });
      expect(off(here(), { x: first.start.x + x, z: first.start.z + z })).toBeLessThan(1e-6);
      expect(off(here(), pathLine(land, params, middle).start)).toBeLessThan(1e-6);
      // It stays there when the storm starts over, and when it is turned: about its middle.
      sim.reset();
      expect(off(here(), { x: first.start.x + x, z: first.start.z + z })).toBeLessThan(1e-6);
      sim.setParams({ heading: 200 });
      sim.reset();
      expect(off(here(), pathLine(land, { ...params, heading: 200 }, middle).start)).toBeLessThan(1e-6);
      sim.setParams({ heading: 60 });
      sim.reset(undefined, base, null);
      expect(off(here(), first.start)).toBeLessThan(1e-6);
    }
    // Another town: nothing stays from this one's path.
    sim.reset(undefined, idFor(base, { x: 9000, z: 0 }), { x: 0, z: 0 });
    sim.reset(undefined, "small:2");
    expect(off(here(), pathLine(townMap(wholeTown("small:2")), params, null).start)).toBeLessThan(1e-6);
    sim.dispose();
  });

  test("TOWN-27: pulling an end leaves the other where it is and changes only the direction and the time at full strength, within 2 to 20 km", () => {
    const land = townMap(wholeTown("medium:3"));
    for (let k = 0; k < PRESETS.length; k++) {
      const p = paramsOf(k, { heading: 60 });
      const line = pathLine(land, p, null);
      for (const end of ["start", "end"] as const)
        for (const to of [{ x: 3000, z: -4000 }, { x: -5000, z: 2000 }, { x: 60_000, z: 0 }, { x: line[end === "end" ? "start" : "end"].x + 10, z: line[end === "end" ? "start" : "end"].z }]) {
          const q = pulled(line, end, to, p);
          expect(Object.keys(q).sort()).toEqual(["heading", "middle", "tMature"]);
          const now = pathLine(land, { ...p, heading: q.heading, tMature: q.tMature }, q.middle);
          const other = end === "end" ? "start" : "end";
          expect(off(now[other], line[other]), `${PRESETS[k]!.name}, ${end}`).toBeLessThan(1e-6);
          expect(now.length).toBeLessThanOrEqual(PATH.most);
          expect(q.tMature).toBeGreaterThanOrEqual(PATH.mature);
          if (q.tMature > PATH.mature) expect(now.length).toBeGreaterThanOrEqual(PATH.least);
          // The end is under the hand wherever the length allows: a second's way and a tenth of a degree off at most.
          const far = off(to, line[other]);
          if (far < PATH.most - 1000 && far > PATH.least + 2000) expect(off(now[end], to), `${PRESETS[k]!.name}, ${end}`).toBeLessThan(50);
        }
      const long = { ...p, tMature: 2500 };
      expect(pathLength({ ...long, tMature: cutBack(long) })).toBeLessThanOrEqual(PATH.most);
      expect(cutBack(p)).toBe(p.tMature);
    }
    expect(within({ x: 1e6, z: -1e6 }, TOWN_TYPES.medium.half)).toEqual({ x: TOWN_TYPES.medium.half, z: -TOWN_TYPES.medium.half });
  });

  test("TOWN-27: wherever the path is put, the town is the same: every tile, only its numbers count from elsewhere", () => {
    const base = wholeTown("medium:3");
    const id = idFor("medium:3", { x: 11_000, z: -8000 });
    expect(id).toBe("medium:3@1,-1");
    expect([townOf(id), partsOf(id), originOf(id)]).toEqual(["medium:3", { type: "medium", number: 3, i: 1, j: -1 }, { x: PATH.step, z: -PATH.step }]);
    // (A short drag redraws nothing; the end of the longest path is never farther than half of it and half a step from the origin.)
    expect(idFor(id, { x: 4000, z: -4800 })).toBe("medium:3");
    expect(PATH.step % TILE).toBe(0);
    const away = new WholeTown(id);
    const o = originOf(id);
    expect(away.plan.cells).toEqual(base.plan.cells);
    const { i, j } = base.at(0, 0);
    let homes = 0;
    for (const [a, b] of [[i, j], [i - 1, j - 1], [i + 2, j - 3]] as const) {
      const [t, u] = [base.tile(a, b)!, away.tile(a, b)!];
      expect([u.homes.length, u.blocks.length, u.trees.length, u.cars.length, u.poles.length]).toEqual([t.homes.length, t.blocks.length, t.trees.length, t.cars.length, t.poles.length]);
      t.homes.forEach((h, k) => {
        const g = u.homes[k]!;
        expect(Math.abs(g.x + o.x - h.x) + Math.abs(g.z + o.z - h.z)).toBeLessThan(1e-6);
        expect({ ...g, x: 0, z: 0 }).toEqual({ ...h, x: 0, z: 0 });
        homes++;
      });
      expect(u.ground).toEqual(t.ground);
    }
    expect(homes).toBeGreaterThan(20);
    expect(away.place).toEqual(base.place);
  });

  test("TOWN-27: the damage's edges on the map lie on both sides of the track, wider on its right, and widest at full strength", () => {
    for (const k of [2, 4, 5, 6]) {
      const p = paramsOf(k, { heading: 0, stormType: "Classic" });
      const edges = damageEdges(p);
      const line = stations({ x: 0, z: 0 }, p, edges);
      const full = line.filter((s) => s.t >= p.tUp && s.t <= p.tUp + p.tMature);
      // (It goes east: left is north, −z.)
      for (const s of full) {
        expect(s.left.z).toBeLessThan(s.z);
        expect(s.right.z).toBeGreaterThan(s.z);
        expect(s.right.z - s.z).toBeGreaterThan(s.z - s.left.z);
      }
      const wide = (s: (typeof line)[number]) => off(s.left, s.right);
      expect(wide(line[0]!)).toBe(0);
      expect(Math.max(...full.map(wide))).toBe(Math.max(...line.map(wide)));
      expect(off(line[line.length - 1]!, pathSpan(0, p))).toBeLessThan(5);
    }
  });

  test("TOWN-27: what it says of the path: homes by the plan within the damage, the parts of town in their order, and that it stays in the fields", () => {
    const land = townMap(wholeTown("medium:1"));
    const p = paramsOf(5, { heading: 90, stormType: "Classic" });
    p.tMature = matureOf(8000, p);
    const edges = damageEdges(p);
    const facts = (middle: { x: number; z: number }) => factsOf(land, stations(pathLine(land, p, middle).start, p, edges));
    const through = facts({ x: 0, z: 0 });
    expect(through.homes).toBeGreaterThan(1000);
    expect(through.parts).toContain("downtown");
    expect(through.parts.indexOf("the south side")).toBeLessThan(through.parts.indexOf("downtown"));
    const outside = facts({ x: -13_000, z: 0 });
    expect(outside).toEqual({ homes: 0, parts: [] });
  });

  test("TOWN-27: dragging the map or sliding two fingers never zooms, a clear pinch does, and a gesture stays what it began as", () => {
    const zooms = (l: MapAct[]) => l.filter((a) => a.do === "zoom").length;
    const slides = (l: MapAct[]) => l.filter((a) => a.do === "slide").reduce((s, a) => ({ x: s.x + (a.do === "slide" ? a.dx : 0), y: s.y + (a.do === "slide" ? a.dy : 0) }), { x: 0, y: 0 });
    // One pointer.
    let g = new MapGestures(() => null);
    g.down(1, 100, 100, false);
    let out = [...Array(40)].flatMap((_, k) => g.move(1, 100 + 5 * k, 100 - 2 * k));
    expect([zooms(out), slides(out)]).toEqual([0, { x: 195, y: -78 }]);
    // Two fingers that slide together, unsteadily: up to 12% nearer and farther apart.
    g = new MapGestures(() => null);
    g.down(1, 100, 300, true);
    g.down(2, 200, 300, true);
    out = [];
    for (let k = 1; k <= 60; k++) {
      const w = 12 * Math.sin(k / 3);
      out.push(...g.move(1, 100 - w / 2, 300 - 4 * k), ...g.move(2, 200 + w / 2, 300 - 4 * k));
    }
    // …and spread wide at last: still the same slide.
    out.push(...g.move(1, 20, 60), ...g.move(2, 380, 60));
    expect(zooms(out)).toBe(0);
    expect(slides(out).y).toBeCloseTo(-240, 6);
    g.up(1);
    g.up(2);
    // A pinch: apart by more than a fifth before the middle has gone anywhere.
    g.down(1, 150, 300, true);
    g.down(2, 250, 300, true);
    out = [...Array(20)].flatMap((_, k) => [...g.move(1, 150 - 3 * k, 300), ...g.move(2, 250 + 3 * k, 300)]);
    expect(zooms(out)).toBeGreaterThan(10);
    // A trackpad: two fingers slide (plain wheel steps), whatever their size; the browser's own pinch zooms, but not a stray step of one.
    g = new MapGestures(() => null);
    out = [...Array(50)].flatMap((_, k) => g.wheel(3, 40, false, 0, 0, k * 16));
    expect([zooms(out), slides(out)]).toEqual([0, { x: -150, y: -2000 }]);
    out = g.wheel(0, 8, true, 0, 0, 50 * 16);
    expect(out).toEqual([]);
    expect(g.wheel(0, 4, true, 0, 0, 5000)).toEqual([]);
    expect(zooms([...Array(10)].flatMap((_, k) => g.wheel(0, 4, true, 0, 0, 5016 + 16 * k)))).toBeGreaterThan(5);
    // Sliding keeps the scale to the last bit; zooming keeps what is under the pointer.
    const [v, o] = [{ x: 10, z: -20, s: 0.0371 }, { w: 500, h: 400 }];
    expect(slid(slid(v, 13.7, -9.1), -400, 220).s).toBe(v.s);
    const z = zoomed(v, o, 120, 300, 1.7, 0.001, 9);
    expect(off(toTown(z, o, 120, 300), toTown(v, o, 120, 300))).toBeLessThan(1e-6);
    const f = fitted({ x0: 0, z0: 0, x1: 9000, z1: 3000 }, o);
    for (const c of [{ x: 0, z: 0 }, { x: 9000, z: 3000 }]) {
      const q = toPage(f, o, c);
      expect(Math.min(q.x, q.y, o.w - q.x, o.h - q.y)).toBeGreaterThan(0);
    }
  });

  test("TOWN-27: the path is grabbed at its ends first, then all along and over the damage's width; a touch that doesn't move it leaves it", () => {
    const [a, b] = [{ x: 100, y: 300 }, { x: 300, y: 100 }];
    const at = (x: number, y: number, finger = false, half = 0) => partAt(a, b, x, y, finger, half);
    expect([at(100, 300), at(106, 295), at(300, 100), at(200, 200), at(200, 230)]).toEqual(["start", "start", "end", "path", null]);
    expect([at(100, 325, true), at(200, 226, true), at(205, 232, false, 30), at(230, 260, false, 500)]).toEqual(["start", "path", "path", null]);
    expect(TOWN_MAP.grabEnd[1]).toBeGreaterThanOrEqual(22);
    const g = new MapGestures((x, y, finger): PathPart | null => at(x, y, finger));
    g.down(1, 200, 200, false);
    expect(g.holding).toBe("path");
    expect(g.move(1, 202, 201)).toEqual([]);
    expect(g.up(1)).toEqual([{ do: "drop", moved: false }]);
    g.down(1, 300, 100, true);
    // (A second finger changes nothing while the path is in hand.)
    g.down(2, 400, 200, true);
    expect(g.move(2, 100, 100)).toEqual([]);
    expect(g.wheel(0, 50, false, 0, 0, 0)).toEqual([]);
    expect(g.move(1, 340, 90)).toEqual([{ do: "pull", part: "end", dx: 40, dy: -10 }]);
    expect(g.up(1)).toEqual([{ do: "drop", moved: true }]);
    expect(g.holding).toBeNull();
  });
});

describe("Spec 24 — the map's colors and its downtown", () => {
  /** sRGB to OKLab (Ottosson 2020), and red-green or blue-yellow color blindness in full (Machado, Oliveira, Fernandes 2009, severity 1), in linear light. */
  const linear = (hex: string) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const lab = ([r, g, b]: number[]) => {
    const [l, m, s] = [0.4122214708 * r! + 0.5363325363 * g! + 0.0514459929 * b!, 0.2119034982 * r! + 0.6806995451 * g! + 0.1073969566 * b!, 0.0883024619 * r! + 0.2817188376 * g! + 0.6299787005 * b!].map(Math.cbrt) as [number, number, number];
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const BLIND = {
    protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
    deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
    tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
  };
  const seen = (c: number[], m?: number[]) => (m ? [0, 3, 6].map((k) => Math.min(1, Math.max(0, m[k]! * c[0]! + m[k + 1]! * c[1]! + m[k + 2]! * c[2]!))) : c);
  const apart = (a: string, b: string, m?: number[]) => {
    const [p, q] = [lab(seen(linear(a), m)), lab(seen(linear(b), m))];
    return 100 * Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!);
  };

  test("TOWN-36: every two kinds of land on the map differ enough to tell them apart, for people who don't see all colors too", () => {
    const kinds = Object.keys(MAP_LAND) as MapLand[];
    expect(kinds.length).toBe(7);
    for (let i = 0; i < kinds.length; i++)
      for (let j = 0; j < i; j++) {
        const [a, b] = [MAP_LAND[kinds[i]!].color, MAP_LAND[kinds[j]!].color];
        const say = `${kinds[i]} and ${kinds[j]}`;
        expect(apart(a, b), say).toBeGreaterThanOrEqual(13);
        for (const [name, m] of Object.entries(BLIND)) expect(apart(a, b, m), `${say}, ${name}`).toBeGreaterThanOrEqual(8);
      }
    // The fields' and large lots' shades are one kind to the eye: nearer to each other than to any other kind.
    for (const f of [...MAP_COLORS.fields, MAP_COLORS.roomy]) expect(apart(f, MAP_LAND.open.color)).toBeLessThan(6);
    // Every use of land has its place in the key.
    expect(Object.values(MAP_LAND).flatMap((k) => k.uses as readonly number[]).sort((a, b) => a - b)).toEqual(Object.values(USE).sort((a, b) => a - b));
  });

  test("TOWN-37: in 20 medium cities downtown is one piece of 18 to 32 blocks round the middle in an outline of its own, with 4 to 7 high-rises, one or more in each quarter, and the map shows those very blocks", () => {
    const S = SKYLINE.medium;
    const counts = new Set<number>();
    const outlines = new Set<string>();
    /** Of the blocks 250 to 450 m from the middle, along its main roads and between them: how many, and how many of them are downtown. */
    const reach = { road: [0, 0], between: [0, 0] };
    for (let no = 1; no <= 20; no++) {
      const w = new WholeTown(`medium:${no}`);
      const { plan: p } = w;
      const down = p.cells.filter((k) => p.use[k] === USE.downtown);
      const main = p.centers.find((c) => c.main)!;
      const d = downtownOf(p)!;
      const core = d.blocks.filter((b) => b.core);
      expect(core.length, `medium ${no}`).toBeGreaterThanOrEqual(18);
      expect(core.length, `medium ${no}`).toBeLessThanOrEqual(32);
      outlines.add(core.map((b) => `${b.u} ${b.v}`).join());
      // One piece that holds the four blocks round the middle, without a hole.
      const has = new Set(core.map((b) => `${b.u} ${b.v}`));
      const flood = (from: [number, number], through: (u: number, v: number) => boolean) => {
        const seen = new Set([from.join(" ")]);
        const list = [from];
        for (const [u, v] of list)
          for (const [a, b] of [[u - 1, v], [u + 1, v], [u, v - 1], [u, v + 1]] as [number, number][])
            if (Math.abs(a) < 12 && Math.abs(b) < 12 && through(a, b) && !seen.has(`${a} ${b}`)) seen.add(`${a} ${b}`), list.push([a, b]);
        return seen;
      };
      for (const [u, v] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) expect(has.has(`${u} ${v}`)).toBe(true);
      expect(flood([0, 0], (u, v) => has.has(`${u} ${v}`)).size, `medium ${no}`).toBe(core.length);
      expect(flood([11, 11], (u, v) => !has.has(`${u} ${v}`)).size, `medium ${no}`).toBe(23 * 23 - core.length);
      for (let v = -8; v < 8; v++)
        for (let u = -8; u < 8; u++) {
          const [x, z] = [Math.abs(u + 0.5) * d.bw, Math.abs(v + 0.5) * d.bd];
          if (Math.hypot(x, z) < 250 || Math.hypot(x, z) > 450) continue;
          const l = x < d.bw || z < d.bd ? reach.road : reach.between;
          l[0]!++;
          if (has.has(`${u} ${v}`)) l[1]!++;
        }
      const highs = skylineOf(p);
      counts.add(highs.length);
      expect(highs.length).toBeGreaterThanOrEqual(S.count[0]);
      expect(highs.length).toBeLessThanOrEqual(S.count[1]);
      expect(highs[0]!.stories).toBeGreaterThanOrEqual(S.top[0]);
      expect(highs[0]!.stories).toBeLessThanOrEqual(S.top[1]);
      for (const k of down) expect(highs.some((h) => h.cell === k && h.stories >= S.low)).toBe(true);
      highs.forEach((h, i) => {
        expect(h.stories).toBeGreaterThanOrEqual(S.low);
        if (i) expect(h.stories).toBeLessThanOrEqual(highs[i - 1]!.stories);
        // Whole on its own block, and no other there.
        expect(d.at(h.x, h.z)?.core).toBe(true);
        expect([-1, 1].every((a) => [-1, 1].every((b) => d.at(h.x + (a * h.w) / 2, h.z + (b * h.d) / 2) === d.at(h.x, h.z)))).toBe(true);
        for (const o of highs.slice(0, i)) expect(Math.abs(o.x - h.x) < (o.w + h.w) / 2 + 6 && Math.abs(o.z - h.z) < (o.d + h.d) / 2 + 6).toBe(false);
      });
      const m = townMap(w);
      expect(m.highs.length).toBe(5 * highs.length);
      for (let k = 0; k < m.highs.length; k += 5) expect(landKind(m, m.highs[k]!, m.highs[k + 1]!)).toBe("downtown");
      // Block by block as it is built: downtown, the shops round it, and houses on the plan's other old blocks.
      for (const k of p.cells.filter((o) => p.use[o] === USE.downtown || p.use[o] === USE.main))
        for (const [a, b] of [[0.1, 0.1], [0.5, 0.4], [0.9, 0.6]] as const) {
          const [x, z] = [p.x0 + ((k % p.n) + a) * p.c, p.z0 + (Math.floor(k / p.n) + b) * p.c];
          const own = d.at(x, z);
          expect(landKind(m, x - w.dx, z - w.dz)).toBe(own ? (own.core ? "downtown" : "shops") : "homes");
        }
    }
    expect(counts.size).toBeGreaterThan(2);
    expect(outlines.size).toBe(20);
    // It reaches out along them.
    expect(reach.road[1]! / reach.road[0]!).toBeGreaterThan(1.3 * (reach.between[1]! / reach.between[0]!));
  });

  test("TOWN-27: seen from close by, the map shows the very streets and homes of the tiles, in the town's coordinates", () => {
    const w = new WholeTown("medium:3@1,0");
    const base = wholeTown("medium:3");
    const { i, j } = base.at(400, 400);
    const [m, t] = [tileMap(base, i, j), base.tile(i, j)!];
    expect(m.homes.length).toBe(6 * t.homes.length);
    t.homes.forEach((h, k) => expect(Math.hypot(m.homes[6 * k]! - h.x, m.homes[6 * k + 1]! - h.z)).toBeLessThan(0.01));
    expect(m.streets.length).toBeGreaterThan(2);
    expect(w.plan.cells).toEqual(base.plan.cells);
  });
});
