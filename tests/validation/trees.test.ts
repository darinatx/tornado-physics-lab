/**
 * Spec 15 validation: tree failure winds against the EF scale's DI 27/28 (WSEC 2006) and the
 * Virot et al. (2016) ~50%-failure wind. Each tree of the preset populations (the default town's
 * lot and street trees, seeds 1–5) is loaded by a steadily rising crown wind on the suburban
 * profile until it fails; its failure wind and mode are recorded (DOD 1–2 losses on the way, as
 * in a pass).
 */
import { describe, expect, test } from "vitest";
import { TERRAIN_BETA } from "../../src/config/wind";
import { failBound, newTreeState, stepTree } from "../../src/core/trees/load";
import type { TreeEvent } from "../../src/core/trees/load";
import type { TreeSpec } from "../../src/core/trees/tree";
import { generateNeighborhood } from "../../src/sim/city";
import { townTrees } from "../../src/sim/trees";

const MPH = 0.44704;
const SEEDS = [1, 2, 3, 4, 5];

/** WSEC 2006 Appendix A (pp. A-66, A-69), mph: expected, lower and upper bound. */
const EF = {
  hardwood: { uprooted: [94, 76, 118], snapped: [107, 93, 134] },
  pine: { uprooted: [87, 73, 113], snapped: [104, 88, 128] },
} as const;

interface Failure {
  kind: TreeSpec["kind"];
  dbh: number;
  mode: "uprooted" | "snapped" | "standing";
  wind: number;
}

function failures(seed: number): Failure[] {
  const trees = townTrees(seed, generateNeighborhood(seed).buildings).filter((t) => t.setting === "lot" || t.setting === "street");
  const out: TreeEvent[] = [];
  return trees.map((t) => {
    const s = newTreeState();
    const bound = failBound(t);
    for (let u = 10; u <= 100 && s.mode === "standing"; u += 0.05) stepTree(t, s, u, 0, TERRAIN_BETA.suburban, bound, 0, out);
    return { kind: t.kind, dbh: t.dbh, mode: s.mode, wind: s.mode === "standing" ? Infinity : s.failWind };
  });
}

const median = (a: number[]): number => {
  const s = [...a].sort((x, y) => x - y);
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2;
};

const runs = new Map<number, Failure[]>();
const run = (seed: number) => runs.get(seed) ?? runs.set(seed, failures(seed)).get(seed)!;

describe("Spec 15 — tree failure winds vs published data", () => {
  test("TREE-04 (validation): DI 27/28 — the median wind of uprooting and of trunk snap lies within the EF bounds, hardwood and softwood", () => {
    const lines: string[] = [];
    for (const kind of ["hardwood", "pine"] as const) {
      for (const mode of ["uprooted", "snapped"] as const) {
        const [exp, lo, hi] = EF[kind][mode];
        const per = SEEDS.map((s) => median(run(s).filter((f) => f.kind === kind && f.mode === mode).map((f) => f.wind / MPH)));
        const m = median(per);
        lines.push(`${kind} ${mode}: ${m.toFixed(0)} mph (seeds ${per.map((x) => x.toFixed(0)).join(", ")}), EF ${exp} (${lo}–${hi}), ${((m / exp - 1) * 100).toFixed(0)}% from expected`);
        expect(m, `${kind} ${mode}`).toBeGreaterThanOrEqual(lo);
        expect(m, `${kind} ${mode}`).toBeLessThanOrEqual(hi);
      }
    }
    console.log("TREE-04:\n  " + lines.join("\n  "));
  }, 300000);

  test("TREE-05 (validation): half the lot and street trees have failed within ±15% of 42 m/s (Virot et al. 2016); snap wind vs size reported", () => {
    const all = SEEDS.flatMap(run);
    const half = median(all.map((f) => f.wind));
    // Snap wind by DBH band (Virot: little dependence on size).
    const bands = [0.2, 0.35, 0.5, 0.7];
    const bySize = bands.slice(1).map((hi, i) => {
      const w = all.filter((f) => f.mode === "snapped" && f.dbh >= bands[i]! && f.dbh < hi).map((f) => f.wind);
      return `DBH ${bands[i]}–${hi} m: ${w.length ? median(w).toFixed(1) : "–"} m/s (n ${w.length})`;
    });
    console.log(`TREE-05: half failed at ${half.toFixed(1)} m/s (Virot 42, ${((half / 42 - 1) * 100).toFixed(0)}%); snap wind ${bySize.join(", ")}`);
    expect(Math.abs(half / 42 - 1)).toBeLessThanOrEqual(0.15);
  }, 300000);
});
