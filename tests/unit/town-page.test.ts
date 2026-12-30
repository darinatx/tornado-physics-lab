/**
 * Spec 24, slice C: the page's copy of a storm over a generated town (TOWN-26): it lays out nothing and is told what joins.
 */
import * as THREE from "three";
import { beforeAll, describe, expect, test } from "vitest";
import { isLead } from "../../src/core/blocks/layout";
import { allFailures } from "../../src/core/damage/building";
import type { Sim } from "../../src/sim/loop";
import type { Report } from "../../src/sim/report/report";
import { SimHost, SimMirror } from "../../src/sim/simMirror";
import { hostServices } from "../../src/sim/simServices";
import { initRapier } from "../../src/sim/structureWorld";
import type { TownHome } from "../../src/sim/towns/home";
import { camera, check, frustum, holds, look, makeLayers } from "../harness/in-view";
import type { Layers } from "../harness/in-view";
import { SECONDS, storm } from "../harness/town-storm";
import type { Run } from "../harness/town-storm";
import { renderReport } from "../../src/ui/report/html";
import { nearestOnPath } from "../../src/core/terrain/paths";
import { reportFromJson, reportJson } from "../../src/sim/report/export";
import { placeDist } from "../../src/sim/report/format";
import { roadsNear } from "../../src/sim/report/places";
import { wholeTown } from "../../src/sim/towns/whole";

describe("the page's copy of a storm over a town built as it comes", () => {
  let run: Run;
  let services: ReturnType<typeof hostServices>;
  let mirror: SimMirror;
  /** Its homes with parts as the storm ends and a while later; and how many tiles each message brought. */
  let open = 0;
  let after = 0;
  const brought: number[] = [];
  /** The app's layers, which grow as tiles join, and the eye that goes with the storm. */
  const layers = makeLayers();
  const eye = { x: 0, y: 60, z: 0, far: 500 };
  const draw = (L: Layers) => {
    const w = mirror.world;
    L.houses.sync(w.altered.homes, false, eye);
    L.trees.sync(w.trees, mirror.time, false, null, eye);
    L.poles.sync(w.poles, mirror.time, false, 1080);
    L.vehicles.sync(w.vehicles, eye, false);
    for (const l of Object.values(L)) l.show(frustum);
  };
  /** A box by its middle, its three sides whichever way round they are listed, and its color. */
  const boxOf = (v: number[]): string => {
    const text = (a: number[]) => a.map((x) => (Math.abs(x) < 5e-4 ? 0 : x).toFixed(3)).join(" ");
    const sides = [0, 4, 8].map((k) => {
      const a = v.slice(k, k + 3);
      const first = a.find((x) => Math.abs(x) >= 5e-4) ?? 0;
      return text(a.map((x) => (first < 0 ? -x : x)));
    });
    return [text(v.slice(12, 15)), ...sides.sort(), text(v.slice(16))].join(" | ");
  };
  /** Every shape there is, by mesh: place, turn, size and color, or a wire's ends. */
  const shapes = (L: Layers) => {
    const out = new Map<string, string[]>();
    for (const [name, l] of Object.entries(L))
      for (const o of l.group.children as THREE.Mesh[]) {
        if (!holds(o)) continue;
        const of = o instanceof THREE.InstancedMesh ? [o.instanceMatrix, o.instanceColor] : [o.geometry.attributes.aA, o.geometry.attributes.aB, o.geometry.attributes.aW];
        const n = o instanceof THREE.InstancedMesh ? o.count : (o.geometry as THREE.InstancedBufferGeometry).instanceCount;
        const list: string[] = [];
        for (let k = 0; k < n; k++) {
          const v = of.flatMap((a) => (a ? Array.from(a.array.slice(k * a.itemSize, (k + 1) * a.itemSize)) : []));
          // (A part or a wire that isn't there has no size, or no thickness.)
          if (o instanceof THREE.InstancedMesh ? v.slice(0, 3).some(Boolean) : v[7]) list.push(name === "houses" && o.name === "box" ? boxOf(v) : v.map((x) => x.toFixed(4)).join(" "));
        }
        // (Homes that changed are in several meshes, by squares of the ground.)
        const key = `${name} ${o.name || out.size}`;
        if (list.length) out.set(key, [...(out.get(key) ?? []), ...list].sort());
      }
    return out;
  };
  /** How often the two were compared, and what was in view then. */
  const compared: { differ: string[]; seen: number; homes: number; trees: number }[] = [];
  const compare = () => {
    // (Trees whose sway can't be seen aren't redrawn, REND-53: switching the damage colors draws them all.)
    layers.trees.sync(mirror.world.trees, mirror.time, true, null, eye);
    draw(layers);
    const fresh = makeLayers();
    draw(fresh);
    const [a, b] = [shapes(layers), shapes(fresh)];
    compared.push({ differ: [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k)?.join() !== b.get(k)?.join()), seen: check(layers, planes).seen, homes: mirror.world.altered.homes.length, trees: mirror.world.trees!.specs.length });
  };
  let planes: readonly THREE.Plane[] = [];
  beforeAll(async () => {
    await initRapier();
    let host: SimHost | null = null;
    const show = () => {
      const m = structuredClone(host!.frame());
      brought.push(m.tiles?.length ?? 0);
      mirror.receive(m);
      if (brought.length % 4 !== 1 || !mirror.world.trees) return;
      const { x, z } = run ? { x: eye.x, z: eye.z } : mirror.snapshot.tornado.center;
      [eye.x, eye.z] = [x, z];
      planes = look([x, 60, z], [x + 300, 0, z + 200]);
      draw(layers);
      if (!run && brought.length % 480 === 1) compare();
    };
    run = storm({}, (sim: Sim) => {
      if (host) return void show();
      services = hostServices(sim);
      host = new SimHost(sim, services);
      mirror = new SimMirror(() => {});
      show();
    }, SECONDS);
    // (The last step's, and then a while in which nothing happens any more.)
    show();
    compare();
    open = mirror.world.buildings.filter((b) => (b as TownHome).open).length;
    for (let k = 0; k < 700; k++) show();
    after = mirror.world.buildings.filter((b) => (b as TownHome).open).length;
  }, 60_000);

  test("TOWN-26: it has every tile, home, tree, pole and car the sim has, in the same places in the lists, told as they join", () => {
    const [a, b] = [run.sim.world, mirror.world];
    expect(b.tiles.map(({ i, j, homes, trees, poles, cars }) => [i, j, homes, trees, poles, cars])).toEqual(a.tiles.map(({ i, j, homes, trees, poles, cars }) => [i, j, homes, trees, poles, cars]));
    expect(brought.filter((n) => n > 0).length).toBeGreaterThan(3);
    const plate = ({ id, x, z, yaw, width, depth, wallHeight, roofRise, wallColor, roofColor }: (typeof a.buildings)[number]) => [id, x, z, yaw, width, depth, wallHeight, roofRise, wallColor, roofColor];
    expect(b.buildings.map(plate)).toEqual(a.buildings.map(plate));
    expect(b.trees!.specs).toEqual(a.trees!.specs);
    expect(b.poles!.specs).toEqual(a.poles!.specs);
    expect(b.vehicles!.specs).toEqual(a.vehicles!.specs);
  });

  test("TOWN-26: what the storm did to them is the same there, part by part", () => {
    const [a, b] = [run.sim.world, mirror.world];
    const hurt = a.buildings.flatMap((h, i) => (h.dod > 0 ? [i] : []));
    expect(hurt.length).toBeGreaterThan(20);
    for (const i of hurt) {
      const [h, k] = [a.buildings[i]!, b.buildings[i]!];
      expect([k.dod, k.rev, k.breached, k.sidingLost, k.coverLost, k.holes, k.peakMph]).toEqual([h.dod, h.rev, h.breached, h.sidingLost, h.coverLost, h.holes, h.peakMph]);
      expect(allFailures(k)).toEqual(allFailures(h));
    }
    expect(b.trees!.histogram).toEqual(a.trees!.histogram);
    expect(b.vehicles!.states.map((s) => s.pos.map(Math.fround))).toEqual(a.vehicles!.states.map((s) => s.pos.map(Math.fround)));
  });

  test("TOWN-26, REND-51: the layers that grew as the tiles joined draw what layers made at once would, each thing in view once", () => {
    expect(compared.length).toBeGreaterThan(3);
    expect(new Set(compared.map((c) => c.trees)).size).toBeGreaterThan(2);
    expect(compared.flatMap((c) => c.differ)).toEqual([]);
    expect(compared.at(-1)!.homes).toBeGreaterThan(20);
    for (const c of compared.slice(1)) expect(c.seen).toBeGreaterThan(100);
  });

  test("REP-30: the storm report has every home and typed building that joined, with its wind, damage history and failures, and says that it counts those near the storm", () => {
    const { buildings } = run.sim.world;
    // (A building of several blocks has one entry.)
    const blocks = run.sim.world.blocks.filter(isLead);
    const open = () => buildings.map((b) => (b as TownHome).open);
    const were = open();
    const report = services.report!("preview", null) as Report;
    expect(open()).toEqual(were);
    const { record } = report;
    expect(blocks.length).toBeGreaterThan(20);
    expect(record.buildings.map((b) => b.id)).toEqual([...buildings, ...blocks].map((b) => b.id));
    const hurt = record.buildings.slice(0, buildings.length).filter((b) => b.dod > 0);
    expect(hurt.length).toBeGreaterThan(20);
    // Some of them in tiles that joined later on.
    expect(hurt.some((b) => b.index >= run.sim.world.tiles[4]!.homes[0])).toBe(true);
    for (const b of hurt) {
      const h = buildings[b.index]!;
      expect([b.dod, b.dodHistory.at(-1)![1]]).toEqual([h.dod, h.dod]);
      expect(b.failures.length).toBe(allFailures(h).length);
      expect(b.failures.length).toBeGreaterThan(0);
      expect(b.peak10).toBeGreaterThan(0);
      expect(b.closestEdge).not.toBeNull();
    }
    const all = buildings.length + blocks.length;
    expect(record.debris.impacts.byHouse.length).toBe(all);
    expect(report.stats.total).toBe(all);
    expect(renderReport(report)).toContain(`of the ${all} buildings the storm came near were damaged`);
  });

  test("REP-31, TOWN-14, TOWN-16: the report names the town and the streets where the storm began, ended and hit hardest, a saved one says the same, and the page knows the town's name", () => {
    const report = services.report!("preview", null) as Report;
    const place = report.record.place!;
    const { town, people } = wholeTown("small:1").place!;
    expect([place.id, place.town, place.people]).toEqual(["small:1", town, people]);
    expect(mirror.place).toEqual({ town, people });
    const page = renderReport(report);
    expect(page).toContain(`at ${town}, a made-up place of about ${people.toLocaleString("en-US")} people`);
    const rated = report.survey.points[report.survey.ratingPoint!]!;
    const roads = roadsNear(place, rated.x, rated.z, placeDist)!;
    expect(roads).toMatch(/^near .+(Street|Avenue|Place|Road|Drive|Lane|Circle|Court|Highway \d+)$/);
    expect(report.narrative.join(" ")).toContain(`${roads}, `);
    expect(report.event.start!.roads).toBeTruthy();
    expect(page).toContain(report.event.start!.roads!);
    // Few roads, not the town's: those round the places it speaks of.
    expect(place.roads.length).toBeLessThan(200);
    // What is said of the rated building is so: no road of the town is nearer.
    const w = wholeTown("small:1");
    const { i, j } = w.at(rated.x, rated.z);
    const least = w.names.roads(i, j).map((r) => ({ name: r.name, d: nearestOnPath(r.path, rated.x + w.dx, rated.z + w.dz).d })).sort((p, q) => p.d - q.d)[0]!;
    expect(roads.startsWith(`near ${least.name}`)).toBe(true);
    const saved = reportFromJson(reportJson(report.record, report.survey, report.preliminary));
    expect(saved.narrative).toEqual(report.narrative);
  });

  test("TOWN-26: the homes to draw by themselves are those something has happened to, each once, and their parts are put away again", () => {
    const { altered, buildings } = mirror.world;
    expect(altered.homes).toEqual(altered.at.map((i) => buildings[i]));
    expect(new Set(altered.at).size).toBe(altered.at.length);
    run.sim.world.buildings.forEach((h, i) => {
      if (h.dod > 0) expect(altered.at).toContain(i);
    });
    expect(altered.at.length).toBeLessThan(buildings.length / 2);
    expect(open).toBeGreaterThan(0);
    expect(after).toBe(0);
  });
});
