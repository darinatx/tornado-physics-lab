/** The plan of whole generated towns (Spec 24): outline, highways, land use and main roads, on 20 towns of each type. */
import { describe, expect, test } from "vitest";
import { LAND, OUTLINE, TILE, TOWN_TYPES, USE } from "../../src/config/towns";
import type { Age, TownType, Use } from "../../src/config/towns";
import { crossPaths, nearestOnPath, throughPoints } from "../../src/core/terrain/paths";
import { highwayFaults } from "../../src/sim/towns/highways";
import type { Highway } from "../../src/sim/towns/highways";
import { homesOn, landAt, planTown } from "../../src/sim/towns/plan";
import type { TownPlan } from "../../src/sim/towns/plan";

const TYPES: TownType[] = ["rural", "small", "medium", "large", "major"];
/** (A major metro's plan takes a second: 20 of them are drawn once, and only here.) */
const made = new Map<string, TownPlan>();
const town = (t: TownType, n: number) => {
  const k = `${t} ${n}`;
  if (!made.has(k)) made.set(k, planTown(t, n));
  return made.get(k)!;
};
const twenty = (t: TownType) => Array.from({ length: 20 }, (_, k) => town(t, k + 1));

/** The longest straight edge toward the fields (m), and how much of the box round it the town fills. */
function outline(p: Pick<TownPlan, "n" | "c" | "use">): { straight: number; fill: number } {
  let [a, b, d, e, had] = [p.n, p.n, 0, 0, 0];
  let most = 0;
  for (let j = 1; j < p.n - 1; j++)
    for (let i = 1; i < p.n - 1; i++)
      if (p.use[j * p.n + i]) [a, b, d, e, had] = [Math.min(a, i), Math.min(b, j), Math.max(d, i + 1), Math.max(e, j + 1), had + 1];
  for (const v of [0, 1])
    for (const g of [-1, 1])
      for (let j = 1; j < p.n - 1; j++)
        for (let i = 1, run = 0; i < p.n - 1; i++) {
          const k = v ? i * p.n + j : j * p.n + i;
          run = p.use[k] && !p.use[v ? k + g : k + g * p.n] ? run + 1 : 0;
          most = Math.max(most, run);
        }
  return { straight: most * p.c, fill: had / ((d - a) * (e - b)) };
}

/** Main roads that end on nothing, and parts that don't hang together. */
function roadFaults(p: TownPlan): string[] {
  const W = p.n / p.q + 1;
  const up = Array.from({ length: W * W }, (_, i) => i);
  const root = (i: number): number => (up[i] === i ? i : (up[i] = root(up[i]!)));
  const legs = new Uint8Array(W * W);
  for (const v of [0, 1] as const)
    for (let k = 0; k < W * W; k++)
      if (p.roads[v][k]) {
        const o = v ? k + W : k + 1;
        legs[k]!++;
        legs[o]!++;
        up[root(k)] = root(o);
      }
  // (One that ends on a highway other than a freeway goes on there; those highways hang together where they cross.)
  const ways = p.highways.filter((h) => h.kind !== "freeway");
  const first = new Map<number, number>();
  const T = p.c * p.q;
  const onWay = (k: number) => ways.findIndex((h) => nearestOnPath(h.path, p.x0 + (k % W) * T, p.z0 + Math.floor(k / W) * T).d < 40);
  const crossing = (k: number, v: 0 | 1): number => ways.findIndex((h) => crossPaths(h.path, [{ x: p.x0 + (k % W) * T, z: p.z0 + Math.floor(k / W) * T, h: v ? Math.PI / 2 : 0, k: 0, l: T }]).length > 0);
  const tie = (h: number, k: number) => {
    if (first.has(h)) up[root(k)] = root(first.get(h)!);
    else first.set(h, k);
  };
  if (ways.length)
    for (let k = 0; k < W * W; k++) {
      if (!legs[k]) continue;
      const on = onWay(k);
      if (on >= 0) {
        legs[k]!++;
        tie(on, k);
      }
      for (const v of [0, 1] as const) if (p.roads[v][k] && crossing(k, v) >= 0) tie(crossing(k, v), k);
    }
  ways.forEach((a, i) => ways.forEach((b, j) => i < j && first.has(i) && first.has(j) && crossPaths(a.path, b.path).length && (up[root(first.get(i)!)] = root(first.get(j)!))));
  const out: string[] = [];
  const inside = (k: number) => k % W > 0 && k % W < W - 1 && k >= W && k < W * (W - 1);
  for (let k = 0; k < W * W; k++) if (legs[k] === 1 && inside(k)) out.push(`${p.type} ${p.number}: a road ends at ${k % W}, ${Math.floor(k / W)}`);
  const parts = new Set(Array.from(legs.keys()).filter((k) => legs[k]).map(root)).size;
  if (parts > 1) out.push(`${p.type} ${p.number}: ${parts} parts`);
  return out;
}

describe("the plan of a whole town (Spec 24)", () => {
  test("TOWN-05: no town of 20 of a type is a box, no edge toward the fields is straight for long, and no two are alike", { timeout: 60000 }, () => {
    // (First that a square is found out.)
    const box = { n: 30, c: 400, use: new Uint8Array(900).map((_, k) => (k % 30 > 5 && k % 30 < 15 && k > 150 && k < 450 ? 1 : 0)) };
    expect(outline(box).fill).toBeGreaterThan(0.95);
    expect(outline(box).straight).toBeGreaterThan(3000);
    for (const t of TYPES.slice(1)) {
      const seen = new Set<string>();
      for (const p of twenty(t)) {
        const o = outline(p);
        expect(o.fill, `${t} ${p.number}`).toBeLessThanOrEqual(OUTLINE.fill);
        expect(o.straight, `${t} ${p.number}`).toBeLessThanOrEqual(OUTLINE.straight + 1);
        seen.add(p.cells.slice().sort((a, b) => a - b).join());
      }
      expect(seen.size).toBe(20);
    }
  });

  test("TOWN-06: homes, built-up area and homes by kind are those of the type's real places", { timeout: 60000 }, () => {
    for (const t of TYPES.slice(1)) {
      const T = TOWN_TYPES[t];
      for (const p of twenty(t)) {
        const say = `${t} ${p.number}`;
        expect(p.homes, say).toBeGreaterThan(T.homes[0] * 0.95);
        expect(p.homes, say).toBeLessThan(T.homes[1] * 1.05);
        const per = p.homes / p.area;
        expect(per, say).toBeGreaterThan(T.density[0] * 0.95);
        expect(per, say).toBeLessThan(T.density[1] * 1.05);
        const by = (u: Use) => p.cells.reduce((a, k) => a + (p.use[k] === u ? homesOn(u, p.age[k] as Age) * p.room[k]! : 0), 0) * p.c * p.c * 1e-6;
        // Within 5 points of what the places have: flats of any size, mobile homes.
        expect(Math.abs((by(USE.flats) + by(USE.main) + by(USE.downtown)) / p.homes - LAND[t].flats), say).toBeLessThan(0.05);
        expect(Math.abs(by(USE.mobile) / p.homes - LAND[t].mobile), say).toBeLessThan(0.05);
        // (What it says it has is what its land holds.)
        expect(p.homes, say).toBe(Math.round(p.cells.reduce((a, k) => a + homesOn(p.use[k] as Use, p.age[k] as Age) * p.room[k]!, 0) * p.c * p.c * 1e-6));
      }
    }
  });

  test("TOWN-32: no highway stops in between, crosses itself, bends too sharply or runs straight for long in town", { timeout: 60000 }, () => {
    // (First that each fault is found out.)
    const way = (pts: [number, number][], r: number, kind: Highway["kind"] = "freeway"): Highway => ({ kind, no: 1, loop: false, path: throughPoints(pts.map(([x, z]) => ({ x, z })), r) });
    const far = 1e5;
    const good = way([[-far, 0], [-4000, 0], [3000, 3000], [far, 3000]], 2000);
    expect(highwayFaults("large", [good])).toEqual([]);
    expect(highwayFaults("large", [way([[-far, 0], [4000, 0]], 2000)])[0]).toMatch(/stops at/);
    expect(highwayFaults("large", [way([[-far, 0], [0, 0], [0, far]], 300)])[0]).toMatch(/bends at 300/);
    expect(highwayFaults("large", [way([[-far, 0], [9000, 0], [9000, 9000], [0, 9000], [0, -far]], 1000)])[0]).toMatch(/crosses itself/);
    expect(highwayFaults("large", [way([[-far, 0], [far, 0]], 2000)], () => true)[0]).toMatch(/straight for/);
    expect(highwayFaults("large", [good, way([[-30000, -far], [-30000, far]], 1000), way([[-29000, -far], [-29000, far]], 1000)]).join()).toMatch(/junctions/);
    for (const t of TYPES) for (const p of twenty(t)) expect(highwayFaults(t, p.highways, (x, z) => landAt(p, x, z) > 0), `${t} ${p.number}`).toEqual([]);
  });

  test("TOWN-33: no two highways run side by side for more than 18 km", { timeout: 60000 }, () => {
    const line = (z: number, no: number): Highway => ({ kind: "freeway", no, loop: false, path: throughPoints([{ x: -1e5, z }, { x: 1e5, z }], 1000) });
    expect(highwayFaults("large", [line(0, 1), line(4000, 2)]).join()).toMatch(/beside another/);
    expect(highwayFaults("large", [line(0, 1), line(7000, 2)])).toEqual([]);
    // (highwayFaults has looked at all hundred towns above; here that it did look at this.)
    for (const p of twenty("major")) expect(highwayFaults("major", p.highways).filter((f) => /beside/.test(f))).toEqual([]);
  });

  test("TOWN-04: every main road leads on at both ends, and all of them hang together", { timeout: 60000 }, () => {
    const one = town("medium", 1);
    const broken = { ...one, roads: [one.roads[0].slice(), one.roads[1].slice()] as TownPlan["roads"] };
    const W = one.n / one.q + 1;
    const k = broken.roads[0].findIndex((r, q) => r === "arterial" && Math.floor(q / W) > 4);
    broken.roads[1][k] = broken.roads[1][k - W] = broken.roads[0][k - 1] = null;
    expect(roadFaults(broken).length).toBeGreaterThan(0);
    for (const t of TYPES) for (const p of twenty(t)) expect(roadFaults(p)).toEqual([]);
  });

  test("TOWN-13: the same type and number give the same plan, another number another", () => {
    for (const t of TYPES.slice(0, 4)) {
      const [a, b] = [planTown(t, 7), planTown(t, 7)];
      expect(b).toEqual(a);
      expect(planTown(t, 8).cells).not.toEqual(a.cells);
    }
  });

  test("a small town's main street is its highway, on a section line of its own grid", () => {
    for (const p of twenty("small")) {
      const h = p.highways[0]!;
      const q = nearestOnPath(h.path, 0, 0);
      expect(q.d).toBeLessThan(1);
      expect(Math.abs(Math.sin(2 * q.h))).toBeLessThan(1e-6);
      const off = (v: number, o: number) => Math.abs((v - o) / (2 * TILE) - Math.round((v - o) / (2 * TILE)));
      expect(Math.min(off(0, p.survey.ox), off(0, p.survey.oz))).toBeLessThan(1e-6);
    }
  });
});
