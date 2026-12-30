import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { BLOCK_CLASS_LABEL, BLOCK_TYPE_IDS, BLOCK_TYPES, ENTRY } from "../../src/config/blockTypes";
import type { BlockTypeId } from "../../src/config/blockTypes";
import { DAMAGE_INDICATORS } from "../../src/config/damageIndicators";
import type { DiId } from "../../src/config/damageIndicators";
import { createBlockBuilding, updateBlockBuilding } from "../../src/core/blocks/damage";
import { blockColumns, entryPlace, randomBlockSpec, worldToBlock } from "../../src/core/blocks/layout";
import { uniformWind } from "../../src/core/blocks/passes";
import { blockReport, equivalentHouseDod, isDestroyed, surveyMph } from "../../src/core/blocks/rating";
import { blockRoofColor, OPEN_JOISTS } from "../../src/core/blocks/pieces";
import { BAY, BAY_GONE, CELL, CELL_GONE } from "../../src/core/blocks/types";
import { unitBox } from "../../src/core/blocks/unit";
import { blockInstances, blockSlots, BLOCK_COLORS, createBlockLayer, wholeBoxes } from "../../src/render/blocks";
import { DOD_COLORS, HOUSE_COLORS } from "../../src/render/houses";
import type { Piece } from "../../src/core/debris/piece";
import { createSim } from "../../src/sim/loop";
import type { Sim } from "../../src/sim/loop";
import { mixedTownPlan } from "../../src/sim/mixedTown";
import { reportFromJson, reportJson, surveyCsv } from "../../src/sim/report/export";
import { buildReport } from "../../src/sim/report/report";
import { buildSurvey } from "../../src/sim/report/survey";
import { createRng } from "../../src/sim/rng";
import { StormRecorder } from "../../src/sim/stormRecord";
import { initRapier } from "../../src/sim/structureWorld";
import type { StormRecord } from "../../src/sim/stormRecord";
import { buildingSummary, failureList } from "../../src/ui/probe";
import { computeReadout } from "../../src/ui/readout";
import { renderReport } from "../../src/ui/report/html";
import type { InstancedMesh } from "three";

const make = (type: BlockTypeId, seed = 1) => createBlockBuilding({ ...randomBlockSpec(type, 100_000 + seed, createRng(seed), 0, 0, 0.4) });
const count = (list: { color: number }[], color: number) => list.filter((x) => x.color === color).length;
/** What a mesh draws, whatever slots it is in: place, turn, size and color of each instance that has a size. */
const shown = (mesh: InstancedMesh): string[] =>
  Array.from({ length: mesh.count }, (_, k) => [...mesh.instanceMatrix.array.slice(16 * k, 16 * k + 16), ...mesh.instanceColor!.array.slice(3 * k, 3 * k + 3)])
    .filter((r) => r.slice(0, 11).some(Boolean))
    .map((r) => r.join(" "))
    .sort();

describe("typed buildings drawn, inspected and reported", () => {
  test("REND-34: an entry door shows a leaf or two in a frame, on its wall, and is gone with it (v1.66)", () => {
    for (const type of ["apartments", "warehouse", "churchNave", "lowRise", "metalBuilding"] as const) {
      const spec = randomBlockSpec(type, 7, createRng(3), 5, -8, 0.4);
      const bare = blockInstances(createBlockBuilding(spec), false);
      for (const [face, leaves] of [[3, 1], [0, 2], [2, 1], [1, 2]] as const) {
        const width = leaves * ENTRY.width;
        const { u } = entryPlace(spec, face, 1, width);
        const b = createBlockBuilding({ ...spec, entries: [{ face, u, width }] });
        const all = blockInstances(b, false);
        expect(all.length).toBeLessThanOrEqual(blockSlots(b));
        const more = all.filter((i) => !bare.some((k) => k.p.every((v, n) => v === i.p[n]) && k.s.every((v, n) => v === i.s[n])));
        expect(more.length, `${type} ${face}`).toBe(1 + leaves);
        expect(all.length).toBe(bare.length + more.length);
        for (const i of more) {
          const l = worldToBlock(b, i.p[0], i.p[1], i.p[2]);
          expect(i.p[1] + i.s[1] / 2).toBeGreaterThan(ENTRY.height);
          expect(i.p[1] + i.s[1] / 2).toBeLessThan(b.storyHeight);
          // It stands out of the wall a little, and is seen there with the few boxes of a whole building too.
          const out = [l.x - b.width / 2, l.z - b.depth / 2, -l.x - b.width / 2, -l.z - b.depth / 2][face]! + Math.min(i.s[0], i.s[2]) / 2;
          expect(out).toBeGreaterThan(0.01);
          expect(out).toBeLessThan(0.1);
        }
        expect(wholeBoxes(b).length).toBe(wholeBoxes(createBlockBuilding(spec)).length + more.length);
        const at = b.bays.findIndex((w) => w.face === face && w.story === b.stories - 1 && Math.abs(w.u - u) < w.len / 2);
        b.bayState[at]! |= BAY.wall;
        const down = createBlockBuilding(spec);
        down.bayState[at]! |= BAY.wall;
        expect(blockInstances(b, false)).toEqual(blockInstances(down, false));
      }
    }
  });

  test.each(BLOCK_TYPE_IDS.filter((t) => !BLOCK_TYPES[t].round))("REND-34: every part of a %s shows exactly while it stands", (type) => {
    const b = make(type);
    const t = BLOCK_TYPES[type];
    const metal = t.family === "metal";
    const framed = t.family === "framed";
    const joist = b.rise > 0 || t.timber ? BLOCK_COLORS.truss : BLOCK_COLORS.joist;
    const lid = b.nx * b.nz; // the roof's cells; the floors' come after
    const spire = t.spire ? 1 : 0; // roofed alike
    const whole = blockInstances(b, false);
    expect(whole.length).toBeLessThanOrEqual(blockSlots(b));
    expect(count(whole, t.glassTop ? BLOCK_COLORS.louver : HOUSE_COLORS.glass)).toBe(b.bays.filter((w) => w.glass).length);
    // (A shed's trim is its roof's color: only the slopes are counted.)
    const roofs = (list: typeof whole) => count(t.farm ? list.filter((i) => i.q[0] || i.q[2]) : list, blockRoofColor(b));
    expect(roofs(whole)).toBe(lid + spire);
    // (A mobile home's floor is one more, on its piers.)
    // (A framed building's floors never go: a slab each.)
    expect(count(whole, BLOCK_COLORS.floorEdge)).toBe(framed ? b.stories - 1 : b.cells.length - lid + (t.unit ? 1 : 0));
    // A gable's ends are wedges, two to an end.
    expect(whole.filter((i) => i.shape === "wedge").length).toBe(b.rise > 0 ? 4 : 0);
    expect(whole.filter((i) => i.shape === "spire").length).toBe(spire);
    // Each part taken by itself removes its own boxes, and nothing else changes.
    const g = b.bays.findIndex((w) => w.glass);
    if (g >= 0) {
      b.bayState[g]! |= BAY.glass;
      // (A window leaves its frame, REND-47; a belfry's louvers nothing.)
      expect(blockInstances(b, false).length).toBe(whole.length - (t.glassTop ? 1 : 0));
      b.bayState[g] = 0;
    }
    // (Every bay of an office building may be glazed: then one with its glass.)
    const solid = b.bays.findIndex((w) => !w.glass && !w.door);
    const plain = solid < 0 ? b.bays.findIndex((w) => !w.door) : solid;
    const pane = b.bays[plain]!.glass ? 4 : 0; // (the wall round it is four boxes, not one)
    b.bayState[plain]! |= BAY.wall | BAY.trim | BAY.parapet | BAY.glass;
    const gone = blockInstances(b, false);
    // Its trim is a sign band or a fascia at the eave, or a mobile home's skirting; a gable end has none, but for a farm building's corner boards.
    const w = b.bays[plain]!;
    const trim = t.unit || t.farm || (!w.story && !(b.rise > 0 && w.face % 2 === 0)) ? 1 : 0;
    const over = t.timber ? 1 : 0; // the stone over an old window, or a shop's sign
    expect(gone.length).toBe(whole.length - 1 - pane - trim - over - (t.parapet > 0 && !w.story ? 1 : 0) + (metal ? 2 : 0));
    b.bayState[plain] = 0;
    const c = Math.min(3, lid - 1);
    b.cellState[c] = CELL.cover | CELL.deck;
    const open = blockInstances(b, false);
    expect(roofs(open)).toBe(lid + spire - 1);
    expect(count(open, joist)).toBe(OPEN_JOISTS);
    b.cellState[c] = CELL.cover | CELL.deck | CELL.roof | CELL.hvac;
    expect(count(blockInstances(b, false), joist)).toBe(0);
    if (b.cells.length > lid && !framed) {
      b.cellState[lid] = CELL_GONE;
      expect(count(blockInstances(b, false), BLOCK_COLORS.floorEdge)).toBe(b.cells.length - lid - 1);
      b.cellState[lid] = 0;
    }
    // Columns under a roof they carry (v1.37): one goes with the last of its cells.
    const cols = blockColumns(b);
    b.cellState[c] = 0;
    expect(count(blockInstances(b, false), BLOCK_COLORS.column)).toBe(cols.length);
    if (cols.length && !framed) {
      const one = cols[Math.floor(cols.length / 2)]!;
      for (const k of one.cells) b.cellState[k] = CELL_GONE;
      expect(count(blockInstances(b, false), BLOCK_COLORS.column)).toBe(cols.filter((k) => k.cells.some((x) => !one.cells.includes(x))).length);
    }
    // All of it down: the slab is left, or a mobile home's floor on its piers.
    b.bayState.fill(BAY_GONE);
    b.cellState.fill(CELL_GONE, 0, framed ? lid : undefined); // (a framed building's floors never go)
    b.crossDown.fill(1);
    b.frameDown.fill(1);
    b.spireDown = true;
    const last = blockInstances(b, false);
    if (framed) {
      // Its frame, floors and slab stand (a penthouse's slab is the roof it is on).
      const left = [cols.length, b.nx + b.nz + 2, b.stories - 1, t.onRoof ? 0 : 1];
      expect([BLOCK_COLORS.column, BLOCK_COLORS.beam, BLOCK_COLORS.floorEdge, BLOCK_COLORS.floor].map((c) => count(last, c))).toEqual(left);
      expect(last.length).toBe(left.reduce((a, n) => a + n, 0));
    } else if (!t.unit) expect(last.length).toBe(1);
    else expect([...new Set(last.map((i) => i.color))].sort()).toEqual([BLOCK_COLORS.pier, BLOCK_COLORS.floorEdge].sort());
  });

  test("REND-34: a rolled mobile home and a fallen spire are drawn where their bodies lie", () => {
    const home = make("singleWide", 2);
    const box = unitBox(home);
    const on = (list: ReturnType<typeof blockInstances>) => list.filter((i) => i.color !== BLOCK_COLORS.pier && i.color !== BLOCK_COLORS.skirting);
    const stood = on(blockInstances(home, false));
    home.rolledAt = 3;
    // Gone with nothing to show for it, but for its piers, down to their bottom course: lower than a floor
    // that comes down over them is thick…
    expect(on(blockInstances(home, false))).toEqual([]);
    const piers = blockInstances(home, false).filter((i) => i.color === BLOCK_COLORS.pier);
    expect(piers.length).toBeGreaterThan(4);
    for (const i of piers) expect(i.p[1] + i.s[1] / 2).toBeLessThan(BLOCK_TYPES.singleWide.unit!.floorDepth);
    // …and on its side 20 m away, every part of it as it was, about the body's middle.
    const side = [Math.SQRT1_2, 0, 0, Math.SQRT1_2] as const;
    const lies = on(blockInstances(home, false, { pos: { x: 20, y: box.dims[1] / 2, z: 5 }, q: side }));
    expect(lies.length).toBe(stood.length);
    for (const i of lies) expect(Math.hypot(i.p[0] - 20, i.p[1] - box.dims[1] / 2, i.p[2] - 5)).toBeLessThan(Math.hypot(...box.dims) / 2 + 0.1);
    for (const i of lies) expect(i.p[1]).toBeGreaterThan(-0.1);
    home.lost.shell = 1; // broken up: its pieces are the debris's to draw
    expect(on(blockInstances(home, false, { pos: { x: 20, y: 2, z: 5 }, q: side }))).toEqual([]);
    const tower = make("churchSteeple", 2);
    tower.spireDown = true;
    const spires = (at?: { x: number; y: number; z: number }) => blockInstances(tower, false, at ? { pos: at, q: [0, 0, 0, 1] } : null).filter((i) => i.shape === "spire");
    expect(spires()).toEqual([]);
    const [s] = spires({ x: 8, y: 1, z: 2 });
    // Lying along its body's length: its foot half its height behind the middle.
    expect(Math.hypot(s!.p[0] - 8, s!.p[1] - 1, s!.p[2] - 2)).toBeCloseTo(BLOCK_TYPES.churchSteeple.spire!.height / 2, 6);
    expect(s!.p[1]).toBeCloseTo(1, 6);
  });

  test("REND-34: one mesh a shape draws them all, and only changed buildings are rewritten; one color, one wind", () => {
    const list = BLOCK_TYPE_IDS.map((t, i) => make(t, i + 1));
    const layer = createBlockLayer();
    layer.sync(list, true);
    expect(layer.group.children.length).toBe(5); // boxes, gable ends, spires, windows, and one of all bins and silos
    const mesh = layer.group.children[0] as InstancedMesh;
    // Each has a run of slots of its own, with little to spare (REND-44); a whole one only for what can be seen from outside (REND-52).
    const own = list.reduce((n, b) => n + wholeBoxes(b).length, 0);
    expect(shown(mesh).length).toBe(own);
    expect(mesh.count).toBeLessThan(own + 4 * list.length);
    const v = mesh.instanceMatrix.version;
    layer.sync(list, true);
    expect(mesh.instanceMatrix.version).toBe(v);
    list[2]!.rev++;
    layer.sync(list, true);
    expect(mesh.instanceMatrix.version).toBe(v + 1);
    for (const b of list.filter((k) => !BLOCK_TYPES[k.type].round)) {
      b.dod = 6;
      const tint = DOD_COLORS[equivalentHouseDod(b.di, 6)]!;
      expect(count(blockInstances(b, true), tint)).toBeGreaterThanOrEqual(b.nx * b.nz);
      expect(count(blockInstances(b, false), tint)).toBe(0);
    }
    const flat = createBlockLayer();
    flat.sync([make("stripMall")], true);
    expect(flat.group.children.length).toBe(2); // (its storefronts are windows)
    const plain = createBlockLayer();
    plain.sync([make("warehouse")], true);
    expect(plain.group.children.length).toBe(1);
    layer.sync([], true);
    expect(layer.group.children.length).toBe(0);
  });

  test("REND-46: a rolled home is drawn where its body is in the very state in which it settles, is hidden or drops out of the debris field", () => {
    const homes = [make("singleWide", 1), make("singleWide", 2)];
    for (const b of homes) b.rolledAt = 1;
    const body = (sourceId: number, x: number, kind = "mobileHome") => ({ id: sourceId, kind, pos: { x, y: 1, z: 0 }, q: [0, 0, 0, 1], sourceId, hidden: false }) as unknown as Piece;
    const layer = createBlockLayer();
    /** At which of these places (x, m) a home is drawn. */
    const at = (flying: Piece[], field: { pieces: Piece[]; dropped: number }) => {
      layer.sync(homes, false, flying, field);
      const fresh = createBlockLayer();
      fresh.sync(homes, false, flying, field);
      const M = (l: typeof layer) => Array.from((l.group.children[0] as InstancedMesh).instanceMatrix.array);
      // (Whatever slots they have.)
      expect(shown(layer.group.children[0] as InstancedMesh)).toEqual(shown(fresh.group.children[0] as InstancedMesh));
      return [100, 200, 300].filter((x) => M(layer).filter((v, k) => k % 16 === 12 && Math.abs(v - x) < 20).length > 5);
    };
    const [a, b] = [body(homes[0]!.id, 100), body(homes[1]!.id, 200)];
    const field = { pieces: [] as Piece[], dropped: 0 };
    expect(at([], field)).toEqual([]);
    expect(at([a, b], field)).toEqual([100, 200]);
    // The first settles, among other pieces; then the second.
    field.pieces.push(body(9001, 0, "shingle"), a, body(9002, 0, "shingle"));
    expect(at([b], field)).toEqual([100, 200]);
    field.pieces.push(b);
    expect(at([], field)).toEqual([100, 200]);
    // Another piece is hidden, then the first home's.
    field.pieces[0]!.hidden = true;
    expect(at([], field)).toEqual([100, 200]);
    a.hidden = true;
    expect(at([], field)).toEqual([200]);
    // The field is full: its oldest drop out as others come in, the first home's new body among them.
    field.pieces.splice(0, 2);
    field.dropped = 2;
    field.pieces.push(body(9003, 0, "shingle"), body(homes[0]!.id, 300));
    expect(at([], field)).toEqual([200, 300]);
    field.pieces.splice(0, 2);
    field.dropped = 4;
    expect(at([], field)).toEqual([300]);
    // Another run: another field.
    expect(at([], { pieces: [], dropped: 0 })).toEqual([]);
  });

  test.each(BLOCK_TYPE_IDS)("INST-23: the inspector on a %s", (type) => {
    const b = make(type, 4);
    expect(blockReport(b).estimate.ef).toBeNull();
    expect(failureList(blockReport(b))).toBe("");
    for (let t = 0, v = 20; b.dod < 5 && v < 120; t++, v += 0.5) updateBlockBuilding(b, uniformWind(b, v, 0.5), 0, 1, t);
    const r = blockReport(b);
    const row = DAMAGE_INDICATORS[b.di].rows[b.dod - 1]!;
    expect(r.description).toBe(row.text);
    expect(r.estimate.mph).toBe(surveyMph(b.di, b.dod, b.cls));
    // Everything lost is listed, in order of its first loss.
    for (const g of r.failures) {
      expect(g.count).toBe(b.lost[g.part]);
      expect(g.count).toBeLessThanOrEqual(g.total);
      expect(g.fellWithWall + g.byDebris).toBeLessThanOrEqual(g.count);
      if (g.windTime < Infinity) expect(g.load).toBeGreaterThan(g.capacity);
    }
    expect(r.failures.map((g) => g.part).sort()).toEqual(Object.entries(b.lost).filter(([, n]) => n > 0).map(([p]) => p).sort());
    expect(r.failures.map((g) => g.time)).toEqual([...r.failures.map((g) => g.time)].sort((x, y) => x - y));
    const html = buildingSummary(r, 50, 10) + failureList(r);
    expect(html).toContain(BLOCK_TYPES[type].label);
    expect(html).toContain(`DI ${b.di}`);
    expect(html).toContain(`DOD ${b.dod}`);
    // A store's class isn't described by a house's parts.
    expect(r.classLabel).toBe(BLOCK_CLASS_LABEL[b.cls]);
    expect(html).not.toMatch(/toe-nail|hurricane strap/);
    expect(html).not.toMatch(/undefined|NaN/);
  });

  describe("REP-26", () => {
    let sim: Sim;
    let rec: StormRecord;
    beforeAll(() => {
      const at = mixedTownPlan(1).blocks.find((b) => b.type === "stripMall")!;
      sim = createSim({ town: "mixed", trees: false, area: { x: at.x, z: at.z, radius: 130 }, start: { x: at.x - 200, z: at.z } }, 1, { vPeak: 85, rMax: 90, heading: 0, translationSpeed: 25, tUp: 0.5 });
      const recorder = new StormRecorder(sim, { appVersion: "test" });
      for (let i = 0; i < 70; i++) sim.advance(0.2);
      rec = recorder.record();
    }, 60_000);

    test("REP-26: every building type is surveyed on its own damage indicator", () => {
      const blocks = sim.world.blocks;
      expect(rec.buildings.length).toBe(sim.world.buildings.length + blocks.length);
      const survey = buildSurvey(rec);
      const damaged = blocks.filter((b) => b.dod > 0);
      expect(damaged.length).toBeGreaterThan(0);
      for (const b of damaged) {
        const p = survey.points.find((q) => q.id === b.id)!;
        const row = DAMAGE_INDICATORS[b.di].rows[b.dod - 1]!;
        expect([p.di, p.type, p.dod, p.description, p.lowMph, p.highMph, p.mph]).toEqual([b.di, b.type, b.dod, row.text, row.lower, row.upper, surveyMph(b.di, b.dod, b.cls)]);
        expect(p.true10Mph).toBeGreaterThan(60);
      }
      const report = buildReport(rec, survey, { preliminary: false });
      const s = report.stats;
      expect(s.byDod.reduce((a, n) => a + n, 0)).toBe(rec.buildings.length);
      expect(s.byDod).toEqual([...sim.snapshot.damageHistogram]);
      expect(s.byType.reduce((a, t) => a + t.total, 0)).toBe(rec.buildings.length);
      expect(s.byType.reduce((a, t) => a + t.destroyed, 0)).toBe(s.destroyed);
      const mall = s.byType.find((t) => t.site === "Strip mall")!;
      expect([mall.di, mall.worst]).toEqual(["DI 10", Math.max(...blocks.filter((b) => b.type === "stripMall").map((b) => b.dod))]);
      const html = renderReport(report);
      expect(html).toContain("By kind of building");
      expect(html).toContain("buildings destroyed");
      expect(html).toContain("Strip mall: ");
      expect(html).not.toMatch(/undefined|NaN/);
      expect(surveyCsv(survey)).toContain("DI 10");
      expect(reportFromJson(reportJson(rec, survey, false)).stats).toEqual(s);
    });

    test("INST-09, REP-26: at any moment the live tally and the report count the same buildings damaged and destroyed, wrecked mobile homes too", async () => {
      await initRapier();
      // Where the mobile home park meets the houses: some of each kind spared, damaged and destroyed.
      const town = createSim({ town: "mixed", trees: false, area: { x: -298, z: 1090, radius: 58 }, start: { x: -458, z: 1130 } }, 1, { vPeak: 48, rMax: 45, heading: 0, translationSpeed: 28, tUp: 0.5 });
      const recorder = new StormRecorder(town, { appVersion: "test" });
      const seen = new Set<number>();
      for (let i = 0; i < 50; i++) {
        town.advance(0.2);
        const live = computeReadout(town.snapshot).tally;
        const at = (dod: (b: { di?: DiId; dod: number }) => boolean) => town.world.buildings.filter(dod).length + town.world.blocks.filter(dod).length;
        expect(live).toEqual({ total: at(() => true), damaged: at((b) => b.dod >= 1), destroyed: at((b) => isDestroyed(b.di ?? 2, b.dod)) });
        if (seen.has(live.destroyed)) continue;
        seen.add(live.destroyed);
        const record = recorder.record();
        const r = buildReport(record, buildSurvey(record), { preliminary: true });
        expect({ total: r.stats.total, damaged: r.stats.damaged, destroyed: r.stats.destroyed }).toEqual(live);
        expect(r.summary.headline.destroyed).toBe(live.destroyed);
      }
      expect(seen.size).toBeGreaterThan(3);
      const homes = town.world.blocks.filter((b) => b.type === "singleWide");
      expect(homes.some((b) => isDestroyed(3, b.dod))).toBe(true);
      expect(homes.some((b) => b.dod > 0 && !isDestroyed(3, b.dod))).toBe(true);
    }, 60_000);

    test("REP-14, REP-26: a report saved before v1.20 still opens, and counts the destroyed by the new rule", () => {
      // Saved by the code of 2026-12-23 (Spec 16 v1.19), when the live tally said 3 destroyed and the report 2:
      // houses at DOD 10, 7, 6 and 9, single-wides at 0, 1, 9, 9 and 5.
      const text = readFileSync(new URL("../fixtures/storm-report-v1.19.json", import.meta.url), "utf8");
      const saved = JSON.parse(text);
      const r = reportFromJson(text);
      expect(r.record).toEqual(saved.record);
      expect(r.survey).toEqual(saved.survey);
      expect([r.stats.total, r.stats.damaged, r.stats.destroyed]).toEqual([9, 8, 6]);
      expect(r.stats.byType.map((t) => [t.site, t.destroyed, t.destroyedFrom])).toEqual([["House", 3, 7], ["Single-wide mobile home", 3, 4]]);
      expect(renderReport(r)).toContain("<td>3</td><td>DOD 4</td><td>DOD 9: ");
      // Saved again, it opens the same.
      expect(reportFromJson(reportJson(r.record, r.survey, r.preliminary)).stats).toEqual(r.stats);
    });

    test("BLDG-25: a school is one building in the tally and the report, with all its blocks' losses", () => {
      const lead = mixedTownPlan(1).blocks.find((b) => b.type === "schoolWing")!;
      const town = createSim({ town: "mixed", trees: false, area: { x: lead.x, z: lead.z, radius: 100 }, start: { x: lead.x - 200, z: lead.z } }, 1, { vPeak: 85, rMax: 90, heading: 0, translationSpeed: 25, tUp: 0.5 });
      const all = town.world.blocks;
      expect(all.map((b) => b.type)).toEqual(["schoolWing", "schoolWing", "schoolGym"]);
      const recorder = new StormRecorder(town, { appVersion: "test" });
      for (let i = 0; i < 60; i++) town.advance(0.2);
      const n = town.world.buildings.length + 1;
      expect(town.snapshot.damageHistogram.reduce((a, x) => a + x, 0)).toBe(n);
      const record = recorder.record();
      expect(record.buildings.length).toBe(n);
      const mine = record.buildings.filter((b) => b.type);
      expect(mine.map((b) => [b.id, b.type, b.di, b.dod])).toEqual([[lead.id, "schoolWing", 15, Math.max(...all.map((b) => b.ownDod))]]);
      expect(mine[0]!.dod).toBeGreaterThan(4);
      for (const part of ["wall", "roof", "deck", "crossWall"] as const)
        expect(mine[0]!.failures.filter((f) => f.part === part).reduce((a, f) => a + f.count!, 0), part).toBe(all.reduce((a, b) => a + b.lost[part], 0));
      const report = buildReport(record, buildSurvey(record), { preliminary: false });
      expect(report.stats.byDod.reduce((a, x) => a + x, 0)).toBe(n);
      expect(report.stats.byType.filter((t) => t.di === "DI 15").map((t) => t.total)).toEqual([1]);
    }, 60_000);

    test("REP-26: a town of houses only is recorded and surveyed as before", () => {
      const only = { ...rec, buildings: rec.buildings.filter((b) => !b.type) };
      const survey = buildSurvey(only);
      expect(only.buildings.every((b) => !("di" in b))).toBe(true);
      expect(survey.points.every((p) => p.di === 2 && !("type" in p) && !("houseDod" in p))).toBe(true);
      const r = buildReport(only, survey, { preliminary: false });
      expect(r.stats.byType).toEqual([]);
      expect(r.stats.byDod).toEqual(only.buildings.reduce((h, b) => (h[b.dod]!++, h), new Array<number>(11).fill(0)));
    });
  });
});
