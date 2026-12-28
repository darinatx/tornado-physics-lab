/**
 * Phase 15 validation: the balanced wind (Spec 01 v4.0) away from the presets and against published profiles. Records only.
 *   npx tsx scripts/validate-wind-balance.ts <part> [--old=<checkout of the code before the phase>]
 * Parts:
 *   settings  4,000 random settings over the controls' whole ranges: the divergence of `windAt` itself (vortex, suction vortices, slow inflow) at random
 *             points, air in against air up through whole cylinders, `inflowBound`, and what waits for the wind (WIND-40) with suction vortices.
 *   life      every preset as the app runs it (`createSim`, its storm on), through its whole life: the balance at each moment, all states finite.
 *   storm     the whole wind (tornado and storm) through circles at 1 to 4 R_max, for LP, Classic and HP storms and cloud bases of 250 m to 2.5 km:
 *             what the storm's own ground wind brings in, against the slow inflow it stands in for (Spec 01, simplifications: "measured in the phase doc").
 *   profile   horizontal wind at 10 to 100 m over its value at 10 m, at the core's edge, old and new, beside the ASCE 7-22 tornado profile.
 *   inflow    the inflow layer's depth and strength at the core's edge against the radar figures Spec 01 cites, old and new.
 */
import { INFLOW, WIND_PARAMS } from "../src/config/wind";
import { PRESETS } from "../src/config/presets";
import { createRng } from "../src/core/math/rng";
import type { TornadoState } from "../src/core/wind/types";
import { SPARE_RATE, WindRateBound } from "../src/core/wind/rateBound";
import { orbitRate, seedSubvortices, subvortexState, vortexCount, widthSwirl } from "../src/core/wind/subvortex";
import { carriedWeight, inflowBound, updraftDepthFor, windAt, windComponents } from "../src/core/wind/windField";
import { sampleSurface } from "../src/core/storm/surfaceSample";
import { createSim } from "../src/sim/loop";
import { defaultParams } from "../src/sim/types";
import type { TornadoParams } from "../src/sim/types";

const args = process.argv.slice(2);
const part = args[0];
const oldPath = args.find((a) => a.startsWith("--old="))?.slice(6);
const rng = createRng(1501);
const pick = (p: { min: number; max: number }) => p.min + rng() * (p.max - p.min);
const f2 = (v: number, n = 2) => v.toFixed(n);

/** Air in through the side of the cylinder (r, z) and up through its top (m³/s per radian), Simpson's rule on the vortex alone. */
function flows(s: TornadoState, r: number, z: number) {
  const simpson = (a: number, b: number, n: number, f: (v: number) => number) => {
    const h = (b - a) / n;
    let t = f(a) + f(b);
    for (let i = 1; i < n; i++) t += (i % 2 ? 4 : 2) * f(a + i * h);
    return (t * h) / 3;
  };
  const D = Math.min(s.updraftDepth ?? INFLOW.updraftDepth, z);
  const zd = Math.min(D, 3 * s.inflowDepth);
  const radial = (y: number) => -windComponents(r, y, s, "open").radial * r;
  const air = simpson(0, zd * (1 - 1e-12), 400, radial) + (D > zd ? simpson(zd, D * (1 - 1e-12), 400, radial) : 0);
  // (steps fine enough for a cylinder of many core radii)
  return { air, up: simpson(0, r, 800, (x) => windComponents(x, z, s, "open").vertical * x) };
}
/** What the core's flow is of, to weigh a mismatch where next to nothing passes. */
const scale = (s: TornadoState) => Math.max(s.updraftMax * s.rMax ** 2 * 0.3, s.inflowRatio * s.vMax * s.rMax * (s.inflowDepth / 2), 1e-9);

function randomState(vortices: boolean): TornadoState {
  const W = WIND_PARAMS;
  // (vMax: also what a life cycle passes through on its way up and down)
  const vMax = rng() < 0.2 ? rng() * 15 : pick(W.vPeak);
  const rMax = rng() < 0.3 ? 20 + rng() * 40 : pick(W.rMax);
  const cloudBase = 250 + rng() * 2250;
  const s: TornadoState = {
    center: { x: 0, z: 0 }, velocity: { x: 0, z: 0 }, vMax, rMax, alpha: pick(W.alpha), outerReach: pick(W.outerReach),
    inflowRatio: pick(W.inflowRatio), inflowDepth: pick(W.inflowLayer) * rMax, updraftMax: pick(W.updraftMax), updraftDepth: updraftDepthFor(cloudBase),
    overshoot: pick(W.overshoot), zPeak: pick(W.zPeak), rotation: rng() < 0.5 ? 1 : -1,
  };
  if (!vortices) return s;
  const sub = subvortexState(s, vortexCount(widthSwirl(s)), rng() * 20, seedSubvortices(createRng(Math.floor(rng() * 1e9))));
  return sub ? { ...s, subvortices: sub } : s;
}

if (part === "settings") {
  // 1. The divergence of the wind the sim uses, by central differences. Its scale: the core's own shear, V/R.
  let worst = { v: 0, text: "" };
  let n = 0;
  let multi = 0;
  for (let k = 0; k < 4000; k++) {
    const s = randomState(true);
    if (s.subvortices && s.subvortices.weight > 0) multi++;
    for (let j = 0; j < 12; j++) {
      const r = s.rMax * (rng() < 0.7 ? rng() * 1.6 : rng() * 6);
      const a = rng() * 2 * Math.PI;
      const D = s.updraftDepth!;
      const y = 0.5 + rng() * (rng() < 0.6 ? 3 * s.inflowDepth : 1.3 * D);
      const h = Math.min(1e-3 * s.rMax, 0.02 * y, 1e-3 * s.inflowDepth);
      // (Across D the vertical wind's slope jumps, as at z_p the swirl's: the middle of a difference may not span either.)
      if (Math.abs(y - D) < 2 * h || Math.abs(y - s.zPeak) < 2 * h) continue;
      // (Nor the kinks in the swirl along the ground: the core's edge, r_o, a suction vortex's own core.)
      if (Math.abs(r - s.rMax) < 2 * h || Math.abs(r - s.outerReach! * s.rMax) < 2 * h) continue;
      const sv = s.subvortices;
      if (sv && Array.from(sv.x).some((x, i) => Math.abs(Math.hypot(r * Math.cos(a) - x, r * Math.sin(a) - sv.z[i]!) - sv.coreRadius) < 2 * h)) continue;
      const p = { x: r * Math.cos(a), y, z: r * Math.sin(a) };
      const at = (dx: number, dy: number, dz: number) => windAt({ x: p.x + dx, y: p.y + dy, z: p.z + dz }, s, "open");
      const div = (at(h, 0, 0).x - at(-h, 0, 0).x + at(0, h, 0).y - at(0, -h, 0).y + at(0, 0, h).z - at(0, 0, -h).z) / (2 * h);
      const of = Math.abs(div) / Math.max(s.vMax / s.rMax, s.updraftMax / D, 1e-6);
      n++;
      if (!(of <= worst.v)) worst = { v: of, text: `V ${f2(s.vMax)}, R ${f2(s.rMax)}, k_r ${f2(s.inflowRatio)}, layer ${f2(s.inflowDepth)}, W ${f2(s.updraftMax)}, D ${f2(D)}, r/R ${f2(r / s.rMax)}, ${f2(y)} m, vortices ${f2(s.subvortices?.weight ?? 0)}` };
    }
  }
  console.log(`divergence of windAt at ${n} points of 4,000 settings (${multi} with suction vortices): at most ${worst.v.toExponential(1)} of the core's shear (${worst.text})`);

  // 2. Whole cylinders, and the bound on the radial wind.
  let bad = { v: 0, text: "" };
  let over = { v: 0, text: "" };
  let infinite = 0;
  for (let k = 0; k < 1000; k++) {
    const s = randomState(false);
    for (const x of [0.1, 0.4, 0.8, 1, 1.4, 2.5, 4.4, 4.6, 8])
      for (const z of [1, 5, 20, 80, 240, s.updraftDepth!, 1500]) {
        const { air, up } = flows(s, x * s.rMax, z);
        if (!Number.isFinite(air + up)) infinite++;
        const own = Math.max(Math.abs(air), Math.abs(up), 0.02 * scale(s));
        const m = Math.abs(air - up) / own;
        if (m > bad.v) bad = { v: m, text: `V ${f2(s.vMax)}, R ${f2(s.rMax)}, k_r ${f2(s.inflowRatio)}, layer ${f2(s.inflowDepth)}, W ${f2(s.updraftMax)}, D ${f2(s.updraftDepth!)}: ${x} R, ${f2(z)} m` };
        const b = Math.abs(windComponents(x * s.rMax, z, s, "open").radial) / Math.max(inflowBound(x * s.rMax, s), 1e-9);
        if (b > over.v) over = { v: b, text: `V ${f2(s.vMax)}, R ${f2(s.rMax)}, layer ${f2(s.inflowDepth)}, D ${f2(s.updraftDepth!)}: ${x} R, ${f2(z)} m` };
      }
  }
  console.log(`air in against air up, 63 cylinders each of 1,000 settings: at most ${(100 * bad.v).toExponential(1)}% apart (${bad.text}); not a number: ${infinite}`);
  console.log(`radial wind over inflowBound: at most ${f2(over.v, 3)} (${over.text})`);

  // 3. What waits for the wind: the test's own check (WIND-40), with settings from the whole range, forward speeds of 0 to 30 m/s, suction vortices on.
  let waits = 0;
  let long = 0;
  let late = 0;
  let worstLate = { v: 0, text: "" };
  for (let k = 0; k < 1500; k++) {
    const base = randomState(false);
    const v = rng() * 30;
    const seed = seedSubvortices(createRng(k + 1));
    const count = vortexCount(widthSwirl(base));
    const vortices = k % 2 === 1;
    // growing, steady or fading: V_max and R_max by up to 5 m/s and 8 m a second, as the fastest life cycles do
    const [dV, dR] = [(rng() - 0.5) * 10, (rng() - 0.5) * 16];
    let orbit = rng() * 10;
    const states: TornadoState[] = [];
    for (let i = 0; i < 18; i++) {
      const t = i / 30;
      const s: TornadoState = { ...base, center: { x: v * t, z: 0 }, velocity: { x: v, z: 0 }, vMax: Math.max(base.vMax + dV * t, 0.1), rMax: Math.max(base.rMax + dR * t, 8), inflowDepth: (base.inflowDepth / base.rMax) * Math.max(base.rMax + dR * t, 8) };
      orbit += orbitRate(s) / 30;
      const sub = vortices ? subvortexState(s, count, orbit, seed) : undefined;
      states.push(sub ? { ...s, subvortices: sub } : s);
    }
    const bound = new WindRateBound(1);
    bound.begin(states[0]!, "open", 0);
    const s0 = states[1]!;
    bound.begin(s0, "open", 1 / 30);
    for (let j = 0; j < 40; j++) {
      const x = rng() < 0.7 ? rng() * 1.8 : rng() * 6;
      const a = rng() * 2 * Math.PI;
      const pt = { x: s0.center.x + x * s0.rMax * Math.cos(a), y: [1, 4, 12, 40][j % 4]!, z: x * s0.rMax * Math.sin(a) };
      const speed = (s: TornadoState) => {
        const w = windAt(pt, s, "open");
        return Math.hypot(w.x, w.y, w.z);
      };
      const now = speed(s0);
      for (const margin of [1.5, 6]) {
        const wait = bound.wait(pt.x, pt.z, margin / SPARE_RATE, 15);
        waits++;
        if (wait > 1) long++;
        let rise = 0;
        for (let i = 1; i < wait; i++) rise = Math.max(rise, speed(states[1 + i]!) - now);
        if (rise > margin) {
          late++;
          if (rise / margin > worstLate.v) worstLate = { v: rise / margin, text: `V ${f2(s0.vMax)} (${f2(dV)}/s), R ${f2(s0.rMax)} (${f2(dR)}/s), k_r ${f2(s0.inflowRatio)}, layer ${f2(s0.inflowDepth)}, W ${f2(s0.updraftMax)}, D ${f2(s0.updraftDepth!)}, speed ${f2(v)}, vortices ${f2(s0.subvortices?.weight ?? 0)}: ${f2(x)} R, ${pt.y} m, margin ${margin}, wait ${wait}, rose ${f2(rise)}` };
        }
      }
    }
  }
  console.log(`waiting for the wind: ${waits} waits over 1,500 settings, ${long} longer than a step; the wind rose past its margin before the look in ${late}${late ? ` (worst: ${worstLate.text})` : ""}`);
}

if (part === "life") {
  for (const p of PRESETS) {
    const sim = createSim({ buildings: false, track: "storm", stormWinds: true, multiVortex: true }, 7, p.params);
    const track = sim.snapshot.groundTrack;
    track.update = track.updateVortices = () => {};
    let worst = { v: 0, t: 0, x: 0, z: 0 };
    let looks = 0;
    let odd = 0;
    while (sim.time < sim.snapshot.lifetime - 0.5) {
      sim.advance(2);
      const s = sim.snapshot.tornado;
      if (s.vMax <= 0) continue;
      looks++;
      for (const x of [0.3, 0.7, 1, 2])
        for (const z of [3, 25, 120, s.updraftDepth!, 900]) {
          const { air, up } = flows(s, x * s.rMax, z);
          const m = Math.abs(air - up) / Math.max(Math.abs(air), Math.abs(up), 0.02 * scale(s));
          if (m > worst.v) worst = { v: m, t: sim.time, x, z };
          const w = windAt({ x: s.center.x + x * s.rMax, y: z, z: s.center.z }, s, sim.snapshot.terrain);
          if (!Number.isFinite(w.x + w.y + w.z)) odd++;
        }
    }
    console.log(`${p.id}: ${looks} moments over ${sim.time.toFixed(0)} s; air in against air up at most ${(100 * worst.v).toExponential(1)}% apart (${worst.t.toFixed(0)} s, ${worst.x} R, ${worst.z} m); not a number: ${odd}`);
    sim.dispose();
  }
}

if (part === "storm") {
  // The storm's ground wind through a circle round the tornado (m/s inward, mean round it), against what the slow inflow would bring there without a storm.
  const rows: Record<string, string | number>[] = [];
  const run = (id: string, type: "LP" | "Classic" | "HP", over: Partial<TornadoParams> = {}) => {
    const q = { ...defaultParams(), ...PRESETS.find((x) => x.id === id)!.params, stormType: type, ...over };
    const sim = createSim({ buildings: false, track: "storm", stormWinds: true, multiVortex: true }, 7, q);
    const track = sim.snapshot.groundTrack;
    track.update = track.updateVortices = () => {};
    const got = [1, 1.5, 2, 3, 4].map(() => ({ storm: 0, slow: 0, all: 0, up: 0 }));
    let n = 0;
    const until = q.tUp + Math.min(q.tMature, 200);
    while (sim.time < until) {
      sim.advance(q.tUp > sim.time ? q.tUp - sim.time + 5 : 15);
      const s = sim.snapshot.tornado;
      const D = s.updraftDepth!;
      n++;
      [1, 1.5, 2, 3, 4].forEach((x, i) => {
        const r = x * s.rMax;
        let storm = 0;
        const M = 144;
        for (let k = 0; k < M; k++) {
          const a = (2 * Math.PI * k) / M;
          const w = sampleSurface(s.storm!, s.center.x + r * Math.cos(a), s.center.z + r * Math.sin(a));
          storm -= (w.x * Math.cos(a) + w.z * Math.sin(a)) / M;
        }
        const g = carriedWeight(r, s);
        // mean over the depth D of the vortex's own inflow, with the slow part as weighed in the app and whole
        const mean = (w: number) => {
          let t = 0;
          for (let j = 0; j < 400; j++) t -= windComponents(r, ((j + 0.5) / 400) * D, s, "open", w).radial / 400;
          return t;
        };
        const up = flows(s, r, D).up / (r * D);
        got[i]!.storm += storm;
        got[i]!.slow += up;
        got[i]!.all += mean(g) + (1 - g) * storm;
        got[i]!.up += up;
      });
    }
    got.forEach((o, i) => rows.push({ preset: id, storm: type, base: q.cloudBase, "r / R": [1, 1.5, 2, 3, 4][i]!, "storm's own, inward m/s": +f2(o.storm / n), "needed for the updraft": +f2(o.up / n), "air in / air up": +f2(o.all / o.up) }));
    sim.dispose();
  };
  for (const type of ["LP", "Classic", "HP"] as const) for (const id of ["ef1-small", "ef4-typical", "ef4-wedge", "ef5-extreme"]) run(id, type);
  for (const base of [250, 2500]) run("ef4-wedge", "Classic", { cloudBase: base });
  console.table(rows);
}

if (part === "profile" || part === "inflow") {
  if (!oldPath) throw new Error("--old=<checkout before the phase>");
  const before = (await import(`${oldPath}/src/core/wind/windField.ts`)) as typeof import("../src/core/wind/windField");
  const oldPresets = ((await import(`${oldPath}/src/config/presets.ts`)) as typeof import("../src/config/presets")).PRESETS;
  const state = (q: Partial<TornadoParams> & { vPeak: number; rMax: number }, was: boolean, speed = 0): TornadoState => {
    const d = { ...defaultParams(), ...q };
    return {
      center: { x: 0, z: 0 }, velocity: { x: speed, z: 0 }, vMax: d.vPeak, rMax: d.rMax, alpha: d.alpha, outerReach: d.outerReach, inflowRatio: d.inflowRatio,
      inflowDepth: was ? 50 : d.inflowLayer * d.rMax, updraftMax: d.updraftMax, updraftDepth: updraftDepthFor(d.cloudBase), overshoot: d.overshoot, zPeak: d.zPeak, rotation: 1,
    };
  };
  if (part === "profile") {
    // Over open ground, at the core's edge on the side where the swirl and the forward motion add. In speed: the standard's factors are of pressure.
    const at = [5, 10, 20, 30, 40, 50, 61, 76.2, 91.4, 100];
    const rows: Record<string, string | number>[] = [];
    for (const [who, field, list] of [["before", before, oldPresets], ["now", { windAt }, PRESETS]] as const)
      for (const p of list) {
        const q = { ...defaultParams(), ...p.params };
        const s = state(q, who === "before", q.translationSpeed);
        // the strongest wind at each height over the pass, as a 3-second gust profile is read
        const top = (y: number) => {
          let m = 0;
          for (let x = 0.7; x <= 1.4; x += 0.01) {
            const w = field.windAt({ x: 0, y, z: x * s.rMax }, s, "open");
            m = Math.max(m, Math.hypot(w.x, w.z));
          }
          return m;
        };
        const ten = top(10);
        rows.push({ preset: p.id, code: who, "10 m, m/s": +f2(ten, 1), ...Object.fromEntries(at.map((y) => [`${y} m`, +f2(top(y) / ten, 3)])) });
      }
    rows.sort((a, b) => PRESETS.findIndex((p) => p.id === a.preset) - PRESETS.findIndex((p) => p.id === b.preset) || (a.code === "before" ? -1 : 1));
    console.table(rows);
  } else {
    const inward = (field: { windComponents: typeof windComponents }, s: TornadoState, y: number, x = 1) => -field.windComponents(x * s.rMax, y, s, "open").radial;
    /** The height below which 86% of the shallow inflow passes (m): what the layer's depth means in Spec 01. */
    const depth = (field: { windComponents: typeof windComponents }, s: TornadoState) => {
      const quiet = { ...s, updraftMax: 0, updraftDepth: 1e9 };
      const step = 0.25;
      const v: number[] = [];
      for (let y = step / 2; y < 1000; y += step) v.push(Math.max(inward(field, quiet, y), 0));
      const all = v.reduce((a, b) => a + b, 0);
      let t = 0;
      for (let i = 0; i < v.length; i++) if ((t += v[i]!) >= 0.8647 * all) return (i + 1) * step;
      return NaN;
    };
    const cases: [string, string, Partial<TornadoParams> & { vPeak: number; rMax: number }, number[]][] = [
      ["Russell, KS 2012 (EF2)", "about 7 / 5 / 1 m/s at 5 / 8 / 14 m; layer 10–14 m", { vPeak: 40, rMax: 60, updraftMax: 34, cloudBase: 450 }, [5, 8, 14]],
      ["Rozel, KS 2013 (EF4)", "layer about 70 m near the tornado (core 350–400 m)", { vPeak: 60, rMax: 375, updraftMax: 30, cloudBase: 400 }, [10, 70, 250]],
      ["LaGrange, WY 2009 (EF2)", "about 40 m/s at 3.5 m, little or none from 30 m up; swirl not given in Spec 01, taken as 45 m/s, core 150 m", { vPeak: 45, rMax: 150, updraftMax: 34, cloudBase: 1000 }, [3.5, 30, 60]],
      ["Stuttgart, AR 2008", "turned inward 40–50° at 1 m, not visibly at 3 m; core taken as 100 m", { vPeak: 40, rMax: 100, updraftMax: 34, cloudBase: 500 }, [1, 3]],
      ["Mulhall, OK 1999 (EF4)", "over 20 m/s at 100 m, 0.6–1 km deep; core about 900 m (800, the setting's most)", { vPeak: 75, rMax: 800, updraftMax: 40, cloudBase: 1000 }, [100, 300, 600]],
    ];
    for (const [name, seen, q, ys] of cases) {
      const say = (field: { windComponents: typeof windComponents }, s: TornadoState) =>
        `${ys.map((y) => `${f2(inward(field, s, y), 1)} at ${y} m (${f2((Math.atan2(inward(field, s, y), field.windComponents(s.rMax, y, s, "open").tangential) * 180) / Math.PI, 0)}°)`).join(", ")}; layer ${f2(depth(field, s), 0)} m`;
      console.log(`${name}: published: ${seen}\n    before: ${say(before, state(q, true))}\n    now:    ${say({ windComponents }, state(q, false))}`);
    }
    // Fallen trees read the wind's angle at the moment they break, a few metres up; Joplin 2011 (EF5): inflow angle 15–25° (NIST), or about 2 of the swirl (Godfrey et al. 2020).
    for (const [who, field, list] of [["before", before, oldPresets], ["now", { windComponents }, PRESETS]] as const) {
      const s = state({ ...defaultParams(), ...list.find((p) => p.id === "ef5-extreme")!.params }, who === "before");
      console.log(`EF5, inflow angle at the core's edge, ${who}: ${[2, 5, 10, 20].map((y) => `${f2((Math.atan2(inward(field, s, y), field.windComponents(s.rMax, y, s, "open").tangential) * 180) / Math.PI, 0)}° at ${y} m`).join(", ")} (Joplin: 15–25°, NIST)`);
    }
  }
}
process.exit(0);
