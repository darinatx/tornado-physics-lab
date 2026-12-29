/**
 * Ways on, off and across a town's highways (Spec 24, Roads: Access, Interchanges). Each check is first shown to find a fault put there on purpose.
 */
import { describe, expect, test } from "vitest";
import { FREEWAYS as F, TILE } from "../../src/config/towns";
import type { TownType } from "../../src/config/towns";
import { crossPaths, nearestOnPath, pathAt, pathEnd, pathLength, pathStart, turnOf } from "../../src/core/terrain/paths";
import type { Along, Path } from "../../src/core/terrain/paths";
import type { Ramp } from "../../src/sim/towns/access";
import { landAt, planTown } from "../../src/sim/towns/plan";
import type { TownPlan } from "../../src/sim/towns/plan";

const made = new Map<string, TownPlan>();
const town = (t: TownType, n: number): TownPlan => made.get(t + n) ?? (made.set(t + n, planTown(t, n)), made.get(t + n)!);
const METROS: [TownType, number][] = [...Array.from({ length: 20 }, (_, k): [TownType, number] => ["large", k + 1]), ...Array.from({ length: 10 }, (_, k): [TownType, number] => ["major", k + 1])];

/** The freeway, and the way along it, that one drives on where a ramp starts or ends: off its middle to the right, going the same way. */
function laneAt(p: TownPlan, a: Along, among: readonly number[]): { road: number; dir: 1 | -1 } | string {
  let [best, off]: [{ road: number; dir: 1 | -1; side: number } | null, number] = [null, Infinity];
  for (const road of among) {
    const o = nearestOnPath(p.highways[road]!.path, a.x, a.z);
    if (o.d > 20) continue;
    const dir = Math.cos(a.h - o.h) > 0 ? 1 : -1;
    const d = Math.abs(turnOf(a.h - (dir > 0 ? o.h : o.h + Math.PI)));
    // (Close to where the two cross, the one it runs along.)
    if (d < off) [best, off] = [{ road, dir, side: -(a.x - o.x) * Math.sin(a.h) + (a.z - o.z) * Math.cos(a.h) }, d];
  }
  if (best && off > (10 * Math.PI) / 180) return `joins at ${((off * 180) / Math.PI).toFixed(0)}°`;
  // (To the right of the middle: `side` is how far the middle lies to its left.)
  if (best) return best.side > 3 ? best : `on the wrong side (${best.side.toFixed(1)} m)`;
  return "starts or ends off the freeways";
}

/** Turns one can't make where freeways meet, and ramps that don't run in lanes. */
function turnFaults(p: TownPlan, ramps: readonly Ramp[] = p.access.ramps): string[] {
  const out: string[] = [];
  p.access.junctions.forEach((j, of) => {
    const say = `${p.type} ${p.number}, junction ${of}`;
    const ways = new Set<string>();
    for (const r of ramps) {
      if (r.of !== of || r.kind === "exit") continue;
      const [a, b] = [laneAt(p, pathStart(r.path), j.roads), laneAt(p, pathEnd(r.path), j.roads)];
      if (typeof a === "string") out.push(`${say}: a ramp ${a}`);
      else if (typeof b === "string") out.push(`${say}: a ramp ${b}`);
      else ways.add(`${a.road}${a.dir}>${b.road}${b.dir}`);
    }
    const [a, b] = j.roads;
    const dirs = [1, -1] as const;
    // (One that ends here comes in one way only.)
    const inward = j.s[0] < 1 ? -1 : 1;
    for (const da of dirs)
      for (const db of dirs) {
        if (j.kind === "cross" || da === inward) if (!ways.has(`${a}${da}>${b}${db}`)) out.push(`${say}: no way from ${a}${da} to ${b}${db}`);
        if (j.kind === "cross" || da === -inward) if (!ways.has(`${b}${db}>${a}${da}`)) out.push(`${say}: no way from ${b}${db} to ${a}${da}`);
      }
  });
  return out;
}

const boxed = (a: Path, b: Path) => {
  const [p, q] = [pathStart(a), pathStart(b)];
  return Math.hypot(p.x - q.x, p.z - q.z) < pathLength(a) + pathLength(b);
};
/** Crossings of ramps with freeways, ramps and main roads that no bridge is recorded for, and roads through a loop. */
function bridgeFaults(p: TownPlan, passes = p.access.overpasses): string[] {
  const out: string[] = [];
  const A = p.access;
  const say = `${p.type} ${p.number}`;
  const noted = (x: number, z: number) => passes.some((o) => Math.hypot(o.x - x, o.z - z) < 30);
  const own = A.ramps.filter((r) => r.kind !== "exit");
  own.forEach((r, k) => {
    const L = pathLength(r.path);
    for (const h of p.highways) {
      if (h.kind !== "freeway") continue;
      for (const c of crossPaths(r.path, h.path)) if (c.s > 25 && c.s < L - 25 && !noted(c.x, c.z)) out.push(`${say}: a ${r.kind} crosses a freeway at ${c.x.toFixed(0)}, ${c.z.toFixed(0)}`);
    }
    for (const o of own.slice(k + 1)) {
      if (o.of !== r.of || !boxed(o.path, r.path)) continue;
      const M = pathLength(o.path);
      for (const c of crossPaths(r.path, o.path)) if (c.s > 60 && c.s < L - 60 && c.t > 60 && c.t < M - 60 && !noted(c.x, c.z)) out.push(`${say}: two ramps cross at ${c.x.toFixed(0)}, ${c.z.toFixed(0)}`);
    }
  });
  for (const e of roadsNear(p))
    for (const r of A.ramps) if (r.kind === "loop" && boxed(e.path, r.path) && crossPaths(e.path, r.path).length) out.push(`${say}: a road through a loop at ${pathStart(r.path).x.toFixed(0)}, ${pathStart(r.path).z.toFixed(0)}`);
  return out;
}

/** Every main road's tile edges near cleared land, as paths. */
function roadsNear(p: TownPlan, roads = p.roads): { v: 0 | 1; i: number; j: number; path: Path }[] {
  const W = p.n / p.q + 1;
  const out: { v: 0 | 1; i: number; j: number; path: Path }[] = [];
  for (const v of [0, 1] as const)
    for (let j = 0; j < W; j++)
      for (let i = 0; i < W; i++) {
        const near = [[i, j], v ? [i - 1, j] : [i, j - 1]].some(([a, b]) => a! >= 0 && b! >= 0 && a! < W - 1 && b! < W - 1 && p.access.cleared.near(a!, b!));
        if (roads[v][j * W + i] && near) out.push({ v, i, j, path: [{ x: p.x0 + i * TILE, z: p.z0 + j * TILE, h: v ? Math.PI / 2 : 0, k: 0, l: TILE }] });
      }
  return out;
}

/** Main roads near a ramp that isn't theirs, on a freeway's land without crossing it, or crossing it too sharply (Access, Interchanges). */
function accessFaults(p: TownPlan, roads = p.roads): string[] {
  const out: string[] = [];
  const A = p.access;
  const say = `${p.type} ${p.number}`;
  const free = p.highways.filter((h) => h.kind === "freeway");
  const list = roadsNear(p, roads);
  const along = (e: (typeof list)[number]) => p.highways.some((h) => h.kind === "highway" && [100, 400, 700].every((s) => nearestOnPath(h.path, pathAt(e.path, s).x, pathAt(e.path, s).z).d < 10));
  A.exits.forEach((x, of) => {
    const ramps = A.ramps.filter((r) => r.kind === "exit" && r.of === of);
    for (const e of list) {
      const m = pathAt(e.path, TILE / 2);
      if (Math.hypot(m.x - x.x, m.z - x.z) > 1200) continue;
      const o = nearestOnPath([{ ...pathStart(e.path), k: 0, l: TILE }], x.x, x.z);
      const line = Math.abs(-(x.x - m.x) * Math.sin(m.h) + (x.z - m.z) * Math.cos(m.h));
      if ((line < 40 && Math.abs(Math.sin(m.h - x.h)) < 0.25) || o.d < 1) continue;
      for (const r of ramps) for (let s = 0, L = pathLength(r.path); s <= L; s += 10) if (nearestOnPath(e.path, pathAt(r.path, s).x, pathAt(r.path, s).z).d < F.roadToRamp - 1) {
        out.push(`${say}: a road ${e.v ? "along z" : "along x"} at ${e.i}, ${e.j} comes near a ramp of exit ${of}`);
        break;
      }
    }
  });
  for (const e of list) {
    const hits = free.flatMap((h) => crossPaths(h.path, e.path));
    for (const c of hits) if (c.angle < F.least - 0.01 && !along(e)) out.push(`${say}: a road crosses at ${((c.angle * 180) / Math.PI).toFixed(0)}° at ${e.i}, ${e.j}`);
  }
  return out;
}

/** Exits too close together or too far apart, and highways that end at a freeway without one. */
function exitFaults(p: TownPlan, exits = p.access.exits): string[] {
  const out: string[] = [];
  const say = `${p.type} ${p.number}`;
  p.highways.forEach((h, road) => {
    if (h.kind !== "freeway") {
      for (const e of [pathStart(h.path), pathEnd(h.path)])
        p.highways.forEach((f, k) => {
          if (f.kind !== "freeway" || nearestOnPath(f.path, e.x, e.z).d > 5) return;
          if (!exits.some((x) => x.road === k && Math.hypot(x.x - e.x, x.z - e.z) < 450)) out.push(`${say}: ${h.no} ends at ${f.no} without an exit, at ${e.x.toFixed(0)}, ${e.z.toFixed(0)}`);
        });
      return;
    }
    const L = pathLength(h.path);
    const at = [...exits.filter((e) => e.road === road).map((e) => ({ s: e.s, town: e.town, exit: true })), ...p.access.junctions.flatMap((j) => j.roads.flatMap((k, q) => (k === road ? [{ s: j.s[q]!, town: true, exit: false }] : [])))].sort((a, b) => a.s - b.s);
    if (h.loop && at.length) at.push({ ...at[0]!, s: at[0]!.s + L });
    for (let k = 1; k < at.length; k++) {
      const d = at[k]!.s - at[k - 1]!.s;
      if ((at[k]!.exit || at[k - 1]!.exit) && d < (at[k]!.town || at[k - 1]!.town ? 1300 : 3000)) out.push(`${say}: ${h.no} has two interchanges ${d.toFixed(0)} m apart`);
      if (d > 17000) out.push(`${say}: ${h.no} runs ${(d / 1000).toFixed(1)} km without an exit`);
    }
  });
  return out;
}

/** Main roads that stop on cleared land. (A highway runs on to where it ends. A ramp's own land may reach a few meters over a corner.) */
function stopFaults(p: TownPlan, roads = p.roads): string[] {
  const out: string[] = [];
  const W = p.n / p.q + 1;
  const spare = F.landRamp - F.roadToRamp + 0.5;
  for (const e of roadsNear(p, roads))
    for (const [end, di] of [[pathStart(e.path), -1], [pathEnd(e.path), 1]] as const) {
      const [i, j] = e.v ? [e.i, e.j + di] : [e.i + di, e.j];
      // (Beyond the map nothing is laid.)
      if (i < 0 || j < 0 || (e.v ? j : i) >= W - 1 || (e.v ? i : j) % (W - 1) === 0) continue;
      if (roads[e.v][j * W + i] || p.access.cleared.at(end.x, end.z) > -spare) continue;
      if (p.highways.some((h) => h.kind !== "freeway" && nearestOnPath(h.path, end.x, end.z).d < 40)) continue;
      out.push(`${p.type} ${p.number}: a road ${e.v ? "along z" : "along x"} at ${e.i}, ${e.j} stops on cleared land`);
    }
  return out;
}

describe("ways on, off and across highways (Spec 24)", () => {
  test("TOWN-33: where two freeways meet one can drive every turn, from lane to lane, and each crossing has its bridge recorded", { timeout: 60000 }, () => {
    const one = town("large", 2);
    const own = one.access.ramps.filter((r) => r.kind !== "exit");
    // (First that a missing ramp, one driven the wrong way, a missing bridge and a road through a loop are found out.)
    expect(turnFaults(one, own.slice(1)).join()).toMatch(/no way/);
    expect(turnFaults(one, own.map((r, k) => (k ? r : { ...r, path: r.path.map((q) => ({ ...q, h: q.h + Math.PI })) }))).length).toBeGreaterThan(0);
    const split = METROS.map(([t, n]) => town(t, n)).find((p) => p.access.junctions.some((j) => j.kind === "end"))!;
    expect(bridgeFaults(split, []).join()).toMatch(/crosses a freeway/);
    const loop = own.find((r) => r.kind === "loop")!;
    const m = pathAt(loop.path, pathLength(loop.path) / 2);
    const [W, i, j] = [one.n / one.q + 1, Math.round((m.x - one.x0) / TILE), Math.floor((m.z - one.z0) / TILE)];
    const through = { ...one, x0: m.x - i * TILE - 10, roads: [one.roads[0], one.roads[1].map((r, k) => (k === j * W + i ? "arterial" : r))] as TownPlan["roads"] };
    expect(bridgeFaults(through).join()).toMatch(/through a loop/);
    let [cross, end] = [0, 0];
    for (const [t, n] of METROS) {
      const p = town(t, n);
      expect(turnFaults(p)).toEqual([]);
      expect(bridgeFaults(p)).toEqual([]);
      for (const c of p.access.junctions) c.kind === "cross" ? cross++ : end++;
    }
    // (Some of each were there to look at.)
    expect(cross).toBeGreaterThan(100);
    expect(end).toBeGreaterThan(20);
  });

  test("TOWN-31, TOWN-32: exits as far apart as they should be, one wherever a highway ends at a freeway, and no other main road near their ramps", { timeout: 60000 }, () => {
    const one = town("large", 1);
    const { exits } = one.access;
    const x = exits.find((e) => e.town)!;
    expect(exitFaults(one, [...exits, { ...x, s: x.s + 900 }]).join()).toMatch(/900 m apart/);
    expect(exitFaults(one, exits.filter((e) => e.road !== x.road)).join()).toMatch(/without an exit/);
    const W = one.n / one.q + 1;
    const v = Math.abs(Math.sin(x.h)) > 0.7 ? 1 : 0;
    const beside = [one.roads[0].slice(), one.roads[1].slice()] as TownPlan["roads"];
    // (Every main road there is, all round it: some run into the ramps.)
    const [a, b] = [Math.floor((x.x - one.x0) / TILE), Math.floor((x.z - one.z0) / TILE)];
    for (let q = b - 1; q <= b + 1; q++) for (let k = a - 1; k <= a + 1; k++) beside[v ? 0 : 1][q * W + k] = "arterial";
    const near = accessFaults(one, beside);
    const shifted = accessFaults({ ...one, x0: one.x0 + (v ? 0 : 250), z0: one.z0 + (v ? 250 : 0) }, beside);
    expect(near.length + shifted.length).toBeGreaterThan(0);
    for (const [t, n] of METROS) {
      const p = town(t, n);
      expect(exitFaults(p)).toEqual([]);
      expect(accessFaults(p)).toEqual([]);
    }
  });

  test("TOWN-42: a main road crosses only where it goes straight on, on the far side too", { timeout: 60000 }, () => {
    // (First that one that stops at a freeway is found out.)
    const one = town("large", 1);
    const W = one.n / one.q + 1;
    const c = one.access.overpasses.find((o) => o.under === "road" && Math.abs(((o.x - one.x0) / TILE) % 1) < 1e-6)!;
    const cut = one.roads[1].slice();
    const [i, j] = [Math.round((c.x - one.x0) / TILE), Math.floor((c.z - one.z0) / TILE)];
    cut[j * W + i] = null;
    const beside = { ...one, z0: one.z0 + (c.z - one.z0 - j * TILE) } as TownPlan;
    expect(stopFaults(beside, [one.roads[0], cut]).length).toBeGreaterThan(0);
    for (const [t, n] of METROS) {
      const p = town(t, n);
      expect(stopFaults(p)).toEqual([]);
    }
    expect(landAt(town("large", 1), 0, 0)).toBeGreaterThan(0);
  });
});
