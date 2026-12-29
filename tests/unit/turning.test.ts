import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { lifecycle, lifetime } from "../../src/core/wind/lifecycle";
import { createFunnel } from "../../src/render/funnel";
import { Turning } from "../../src/render/turning";
import { defaultParams } from "../../src/sim/types";
import { baseState } from "../helpers";

/** What is drawn turning (Spec 06 REND-70): the angle is the rate added up, not the time times the rate now. */
describe("Turning (Spec 06)", () => {
  // the app's default tornado, both ways round
  const p = { ...defaultParams(), tUp: 60, tMature: 220, tRope: 90 };
  const rateAt = (t: number): number => {
    const l = lifecycle(t, p);
    return l.vMax / Math.max(l.rMax, 1);
  };

  test("REND-70: the storm-off view's funnel and dust turn at V_max / R_max all the tornado's life, never back", () => {
    for (const sense of [1, -1] as const) {
      const f = createFunnel();
      const mats = [f.mesh.material, f.whirls[0]!.material] as THREE.ShaderMaterial[];
      const dt = 0.5;
      let last: (number | null)[] = [null, null];
      const seen = [0, 0];
      for (let t = 1; t < lifetime(p); t += dt) {
        const l = lifecycle(t, p);
        f.update(baseState({ vMax: l.vMax, rMax: l.rMax, rotation: sense }), 1200, t);
        // the angle of what is drawn (a weak tornado's air may not condense: dust, but no funnel)
        const now = mats.map((m) => (f.mesh.visible && m.visible ? m.uniforms.uSpin!.value * 2 * Math.PI : null));
        const [a, b] = [rateAt(t - dt), rateAt(t)];
        for (let i = 0; i < 2; i++) {
          if (last[i] === null || now[i] === null) continue;
          const rate = (sense * (now[i]! - last[i]!)) / dt;
          expect(rate, `t ${t} s`).toBeGreaterThan(Math.min(a, b) * 0.99 - 1e-6);
          expect(rate, `t ${t} s`).toBeLessThan(Math.max(a, b) * 1.01 + 1e-6);
          seen[i]!++;
        }
        last = now;
      }
      // most of its 370 s, the widening (58-70 s) and the roping out (296-354 s) among them
      expect(seen[0]).toBeGreaterThan(550);
      expect(seen[1]).toBeGreaterThan(700);
    }
  });

  test("REND-70: it has turned as far at 5 frames a second as at 60, and a new run starts from the same angle", () => {
    const turned = (fps: number, a = new Turning()): number => {
      for (let i = 0; i <= lifetime(p) * fps; i++) a.to(i / fps, rateAt(i / fps));
      return a.angle;
    };
    let exact = 0;
    for (let t = 0.0005; t < lifetime(p); t += 0.001) exact += rateAt(t) * 0.001;
    expect(turned(60) / exact).toBeCloseTo(1, 3);
    expect(turned(5) / exact).toBeCloseTo(1, 2);
    const again = new Turning();
    const first = turned(60, again);
    expect(turned(60, again)).toBe(first); // the clock went back to 0
    // first drawn in the middle of a run, or drawn twice at one time: it doesn't jump
    const mid = new Turning();
    expect(mid.to(200, 0.2)).toBe(0);
    expect(mid.to(201, 0.2)).toBeCloseTo(0.2, 9);
    expect(mid.to(201, 0.1)).toBeCloseTo(0.2, 9);
  });

  test("REND-70: the storm view's funnel, dust and updraft bands take their angles from it", () => {
    const src = (f: string) => readFileSync(new URL(`../../src/render/${f}`, import.meta.url), "utf8");
    const layer = src("storm/stormLayer.ts");
    expect(src("storm/shaders.ts")).not.toMatch(/uTime\s*\*\s*uSpin|uSpin\s*\*\s*uTime/);
    expect(layer).toMatch(/TOR\.uSpin\.value = \w+\.to\(clock\.animT, /);
    expect(layer).toMatch(/U\.uMesoAng\.value = \w+\.to\(clock\.animT, /);
  });
});
