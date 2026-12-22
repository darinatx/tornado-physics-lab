import { beforeAll, describe, expect, test } from "vitest";
import { BLOCK_CLASS_LABEL, BLOCK_TYPE_IDS, BLOCK_TYPES } from "../../src/config/blockTypes";
import type { BlockTypeId } from "../../src/config/blockTypes";
import { DAMAGE_INDICATORS } from "../../src/config/damageIndicators";
import { createBlockBuilding, updateBlockBuilding } from "../../src/core/blocks/damage";
import { blockColumns, randomBlockSpec } from "../../src/core/blocks/layout";
import { uniformWind } from "../../src/core/blocks/passes";
import { blockReport, equivalentHouseDod, surveyMph } from "../../src/core/blocks/rating";
import { BAY, CELL } from "../../src/core/blocks/types";
import { blockInstances, blockSlots, BLOCK_COLORS, createBlockLayer } from "../../src/render/blocks";
import { DOD_COLORS, HOUSE_COLORS } from "../../src/render/houses";
import { createSim } from "../../src/sim/loop";
import type { Sim } from "../../src/sim/loop";
import { mixedTownPlan } from "../../src/sim/mixedTown";
import { reportFromJson, reportJson, surveyCsv } from "../../src/sim/report/export";
import { buildReport } from "../../src/sim/report/report";
import { buildSurvey } from "../../src/sim/report/survey";
import { createRng } from "../../src/sim/rng";
import { StormRecorder } from "../../src/sim/stormRecord";
import type { StormRecord } from "../../src/sim/stormRecord";
import { buildingSummary, failureList } from "../../src/ui/probe";
import { renderReport } from "../../src/ui/report/html";
import type { InstancedMesh } from "three";

const make = (type: BlockTypeId, seed = 1) => createBlockBuilding({ ...randomBlockSpec(type, 100_000 + seed, createRng(seed), 0, 0, 0.4) });
const count = (list: { color: number }[], color: number) => list.filter((x) => x.color === color).length;

describe("typed buildings drawn, inspected and reported", () => {
  test.each(BLOCK_TYPE_IDS)("REND-34: every part of a %s shows exactly while it stands", (type) => {
    const b = make(type);
    const metal = BLOCK_TYPES[type].family === "metal";
    const whole = blockInstances(b, false);
    expect(whole.length).toBeLessThanOrEqual(blockSlots(b));
    expect(count(whole, HOUSE_COLORS.glass)).toBe(b.bays.filter((w) => w.glass).length);
    expect(count(whole, BLOCK_COLORS.roof[type])).toBe(b.cells.length);
    // Each part taken by itself removes its own boxes, and nothing else changes.
    const g = b.bays.findIndex((w) => w.glass);
    if (g >= 0) {
      b.bayState[g]! |= BAY.glass;
      expect(blockInstances(b, false).length).toBe(whole.length - 1);
      b.bayState[g] = 0;
    }
    const plain = b.bays.findIndex((w) => !w.glass && !w.door);
    b.bayState[plain]! |= BAY.wall | BAY.trim | BAY.parapet;
    const gone = blockInstances(b, false);
    expect(gone.length).toBe(whole.length - 2 - (BLOCK_TYPES[type].parapet > 0 ? 1 : 0) + (metal ? 2 : 0));
    b.bayState[plain] = 0;
    b.cellState[3] = CELL.cover | CELL.deck;
    const open = blockInstances(b, false);
    expect(count(open, BLOCK_COLORS.roof[type])).toBe(b.cells.length - 1);
    expect(count(open, BLOCK_COLORS.joist)).toBe(3);
    b.cellState[3] = CELL.cover | CELL.deck | CELL.roof | CELL.hvac;
    expect(count(blockInstances(b, false), BLOCK_COLORS.joist)).toBe(0);
    // Columns under a roof they carry (v1.37): one goes with the last of its cells.
    const cols = blockColumns(b);
    b.cellState[3] = 0;
    expect(count(blockInstances(b, false), BLOCK_COLORS.column)).toBe(cols.length);
    if (cols.length) {
      const one = cols[Math.floor(cols.length / 2)]!;
      for (const k of one.cells) b.cellState[k] = 31;
      expect(count(blockInstances(b, false), BLOCK_COLORS.column)).toBe(cols.filter((c) => c.cells.some((k) => !one.cells.includes(k))).length);
    }
    // All of it down: the floor is left, with whatever frames stand.
    b.bayState.fill(63);
    b.cellState.fill(31);
    b.crossDown.fill(1);
    b.frameDown.fill(1);
    expect(blockInstances(b, false).length).toBe(1);
  });

  test("REND-34: one mesh draws them all, and only changed buildings are rewritten; one color, one wind", () => {
    const list = BLOCK_TYPE_IDS.map((t, i) => make(t, i + 1));
    const layer = createBlockLayer();
    layer.sync(list, true);
    expect(layer.group.children.length).toBe(1);
    const mesh = layer.group.children[0] as InstancedMesh;
    expect(mesh.count).toBe(list.reduce((n, b) => n + blockSlots(b), 0));
    const v = mesh.instanceMatrix.version;
    layer.sync(list, true);
    expect(mesh.instanceMatrix.version).toBe(v);
    list[2]!.rev++;
    layer.sync(list, true);
    expect(mesh.instanceMatrix.version).toBe(v + 1);
    for (const b of list) {
      b.dod = 6;
      const tint = DOD_COLORS[equivalentHouseDod(b.di, 6)]!;
      expect(count(blockInstances(b, true), tint)).toBeGreaterThan(b.cells.length);
      expect(count(blockInstances(b, false), tint)).toBe(0);
    }
    layer.sync([], true);
    expect(layer.group.children.length).toBe(0);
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
