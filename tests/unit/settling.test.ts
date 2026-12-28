/** Spec 16 v1.21: in the app a run goes on after the tornado until its debris is down. */
import { describe, expect, test } from "vitest";
import { REPORT } from "../../src/config/report";
import type { Piece } from "../../src/core/debris/piece";
import { createSim } from "../../src/sim/loop";
import type { Sim } from "../../src/sim/loop";
import { SettleWatch } from "../../src/sim/settling";
import { SimHost, SimMirror } from "../../src/sim/simMirror";
import type { ToHost } from "../../src/sim/simMirror";
import { hostServices } from "../../src/sim/simServices";
import { defaultParams } from "../../src/sim/types";
import { phaseText, settlingText } from "../../src/ui/readout";

const LIFE = 7;

/** Just what the watch reads of a sim, moved by hand: `t` seconds after the tornado died. */
function stand() {
  const pieces: { id: number; pos: { x: number; y: number; z: number }; resting: boolean; hidden?: boolean }[] = [];
  const vehicles: { pos: number[]; moving: boolean; time: number }[] = [];
  const now = { t: 0, aloft: 0, light: 0, damage: 5, phase: "dissipated" };
  const sim = {
    get snapshot() {
      return { time: LIFE + now.t, lifetime: LIFE, phase: now.phase, damageVersion: now.damage, debris: { aloft: now.aloft, light: now.light } };
    },
    debris: { pieces },
    world: { vehicles: { states: vehicles } },
  } as unknown as Sim;
  const watch = new SettleWatch();
  /** Look every 0.1 s until the debris is down (s after the tornado), or null by `cap`. */
  const until = (cap: number, each: (t: number) => void = () => {}): number | null => {
    for (let k = 1; k <= cap * 10; k++) {
      now.t = k / 10;
      each(now.t);
      if (watch.look(sim)) return now.t;
    }
    return null;
  };
  const piece = (id: number, y = 0) => {
    const p = { id, pos: { x: 0, y, z: 0 }, resting: false };
    pieces.push(p);
    return p;
  };
  return { now, pieces, vehicles, sim, watch, until, piece };
}

describe("Spec 16 v1.21: a run ends once its debris is down", () => {
  // The quiet time, and up to a look (1 s) more on either side of it.
  const after = (t: number | null, last: number) => {
    expect(t).not.toBeNull();
    expect(t!).toBeGreaterThanOrEqual(last + REPORT.settle.quiet - REPORT.settle.every);
    expect(t!).toBeLessThanOrEqual(last + REPORT.settle.quiet + REPORT.settle.every + 0.11);
  };

  test("REP-28: with nothing on the move it is down 3 s after the tornado", () => {
    const s = stand();
    const t = s.until(20)!;
    expect(t).toBeGreaterThan(REPORT.endDelay);
    expect(t).toBeLessThan(REPORT.endDelay + REPORT.settle.every + 0.11);
  });

  test("REP-28: not while a piece is aloft or paper in the air, nor for 5 s after", () => {
    for (const kind of ["aloft", "light"] as const) {
      const s = stand();
      s.now[kind] = 2;
      after(s.until(200, (t) => void (t >= 60 && (s.now[kind] = 0))), 60);
    }
  });

  test("REP-28: not while a loose piece moves, however slowly it goes on; one that lies down is done", () => {
    const s = stand();
    const p = s.piece(1, 80);
    // falls for 40 s, creeps at 0.15 m/s for 20 s, lies down
    after(s.until(200, (t) => {
      if (t <= 40) p.pos.y = 80 - 2 * t;
      else if (t <= 60) p.pos.x = 0.15 * (t - 40);
      else p.resting = true;
    }), 60);
  });

  test("REP-28: not while a vehicle rolls or damage still changes", () => {
    const s = stand();
    const v = { pos: [0, 0, 0], moving: true, time: 1 };
    s.vehicles.push(v, { pos: [9, 0, 9], moving: false, time: Infinity });
    after(s.until(200, (t) => {
      v.pos[0] = Math.min(t, 20);
      v.moving = t < 20;
    }), 20);
    const d = stand();
    after(d.until(200, (t) => {
      d.now.light = t < 28 ? 1 : 0; // (paper in the air till shortly before)
      if (t >= 30) d.now.damage = 6;
    }), 30);
  });

  test("REP-28: what only twitches in place, awake or now and then asleep, doesn't hold it up, and is told apart from what moves", () => {
    const s = stand();
    const twitch = s.piece(1);
    const nods = s.piece(2);
    const slides = s.piece(3);
    let counted = 0;
    after(s.until(200, (t) => {
      twitch.pos.x = 0.2 * Math.sin(37 * t);
      nods.resting = Math.floor(t) % 3 === 0;
      slides.pos.z = Math.min(t, 50);
      if (t > 20 && t < 45) counted = Math.max(counted, s.watch.moving);
    }), 50);
    expect(counted).toBe(1);
    expect(s.watch.lying(s.sim).map((x) => x.piece.id).sort()).toEqual([1, 3].concat(nods.resting ? [] : [2]).sort());
  });

  test("REP-28: it waits 20 minutes at most, and starts over if the tornado comes back", () => {
    const s = stand();
    s.now.light = 1;
    const t = s.until(REPORT.settle.longest + 30)!;
    expect(t).toBeGreaterThan(REPORT.settle.longest);
    expect(t).toBeLessThan(REPORT.settle.longest + REPORT.settle.every + 0.11);
    // (a longer lifetime set meanwhile)
    s.now.phase = "mature";
    expect(s.watch.look(s.sim)).toBe(false);
    expect(s.watch.moving).toBe(0);
  });

  /** A short tornado over open ground; as it dies, shingles are let go 60 m up and one piece above the cloud base. */
  const LIFECYCLE = { tUp: 2, tMature: 3, tRope: 2 };
  const makeSim = () => {
    let put = false;
    return createSim(
      {
        buildings: false,
        lofting: true,
        inject: {
          debris: (t, f) => {
            if (put || t < LIFE) return;
            put = true;
            for (let i = 0; i < 6; i++) f.launch("shingle", { x: 40 * i, y: 60, z: 0 }, { x: 5, y: 0, z: 0 }, [0, 0, 0, 1], t);
            const p = f.launch("shingle", { x: 0, y: defaultParams().cloudBase + 60, z: 300 }, { x: 0, y: 0, z: 0 }, [0, 0, 0, 1], t);
            f.pieces.splice(f.pieces.indexOf(p), 1);
            f.loft(p);
          },
        },
      },
      4,
      { heading: 0, translationSpeed: 18, vPeak: 40, rMax: 60, ...LIFECYCLE },
    );
  };

  test("REP-28: in the app the run waits for debris in the air, tells the page how much, and reports all of it down; elsewhere it ends as before", () => {
    const run = (untilSettled: boolean) => {
      const sim = makeSim();
      const host = new SimHost(sim, hostServices(sim, untilSettled ? { untilSettled } : {}));
      const toHost: ToHost[] = [];
      const mirror = new SimMirror((m) => toHost.push(structuredClone(m)));
      mirror.receive(structuredClone(host.frame()));
      let offered = false;
      mirror.onOffer = (on) => (offered = on);
      const seen: (number | null)[] = [];
      let early: number | null = null;
      while (!sim.stopped && sim.time < 400) {
        mirror.advance(0.1);
        while (toHost.length) {
          const r = host.handle(toHost.shift()!);
          if (r) mirror.receive(structuredClone(r));
        }
        if (sim.time < LIFE - 0.2) early = mirror.settling;
        else seen.push(mirror.settling);
      }
      return { sim, host, offered, seen, early, mirror };
    };
    const app = run(true);
    expect(app.sim.stopped).toBe(true);
    expect(app.offered).toBe(true);
    // Down from above the cloud base: far longer than 3 s, and nothing left in the air.
    expect(app.sim.time).toBeGreaterThan(LIFE + 20);
    expect(app.sim.time).toBeLessThan(400);
    const d = app.sim.snapshot.debris;
    expect([d.aloft, d.light, app.sim.debris.pieces.filter((p: Piece) => !p.resting && !p.hidden).length]).toEqual([0, 0, 0]);
    // The page: nothing said while the tornado is there, then the count, down to none, and nothing once it's over.
    expect(app.early).toBeNull();
    expect(Math.max(...app.seen.map((n) => n ?? 0))).toBe(7);
    expect(app.seen.at(-2)).toBe(0);
    expect(app.mirror.settling).toBeNull();
    const r = app.host.handle({ type: "report", id: 1, kind: "current", preset: null, seq: 0 } as unknown as ToHost) as { report: { debris: { lofted: { aloft: { pieces: number }; returned: { landed: { pieces: number } } } } } };
    expect(r.report.debris.lofted.aloft.pieces).toBe(0);
    expect(r.report.debris.lofted.returned.landed.pieces).toBe(1);

    const other = run(false);
    expect(other.sim.time).toBeGreaterThan(LIFE + REPORT.endDelay);
    expect(other.sim.time).toBeLessThan(LIFE + REPORT.endDelay + 0.2);
    expect(other.seen.every((n) => n === null)).toBe(true);
    app.sim.dispose();
    other.sim.dispose();
  });

  test("REP-28: the status line says what the run waits for, and the readout how long the tornado has been gone", () => {
    expect(settlingText(1429)).toBe("Tornado over · 1,429 pieces of debris still coming down · ⏹ Stop & Report ends the run now");
    expect(settlingText(1)).toContain("1 piece of debris still");
    expect(settlingText(0)).toBe("Tornado over · the debris is down, the report is next");
    expect(phaseText({ phase: "dissipated", time: 409.6, lifetime: 370 })).toBe("Dissipated · 39 s ago");
    expect(phaseText({ phase: "mature", time: 100.2, lifetime: 370 })).toBe("Mature · 100 s / 370 s");
  });
});
