/**
 * Spec 21 (mobile) slice B: the gesture classifier, taps, the touch-camera mapping and exports.
 * (The layout criteria are in mobile.test.ts.)
 */
import { describe, expect, test } from "vitest";
import { CAMERA, TOUCH } from "../../src/config/render";
import { flyStep, lookStep, NO_KEYS, type TouchCameraStep } from "../../src/render/cameraFly";
import { GestureTracker, touchCameraStep, type GestureOut, type Pt } from "../../src/ui/touch";
import { exportFile } from "../../src/ui/share";

type Frame = { t: number; pts: Record<number, Pt> };

/** Play a recorded gesture (finger positions per frame) through a tracker; fingers appear when
 *  first listed and lift when no longer listed. Returns every output and the class seen. */
function play(frames: Frame[], tracker = new GestureTracker()): { out: GestureOut[]; classes: string[] } {
  const out: GestureOut[] = [];
  const classes: string[] = [];
  let prev: Record<number, Pt> = {};
  for (const f of frames) {
    for (const id of Object.keys(prev).map(Number)) if (!(id in f.pts)) out.push(...tracker.up(id, prev[id]!, f.t));
    for (const [k, p] of Object.entries(f.pts)) {
      const id = Number(k);
      out.push(...(id in prev ? tracker.move(id, p, f.t) : tracker.down(id, p, f.t)));
    }
    out.push(...tracker.tick(f.t));
    classes.push(tracker.gesture);
    prev = f.pts;
  }
  return { out, classes };
}

/** Two fingers about a center: spacing d, angle a (rad, screen), center c. */
const two = (c: Pt, d: number, a: number): Record<number, Pt> => ({
  1: { x: c.x - (Math.cos(a) * d) / 2, y: c.y - (Math.sin(a) * d) / 2 },
  2: { x: c.x + (Math.cos(a) * d) / 2, y: c.y + (Math.sin(a) * d) / 2 },
});
/** A gesture of n frames 16 ms apart, then the fingers lift. */
function gesture(n: number, at: (k: number) => Record<number, Pt>, t0 = 0): Frame[] {
  const f: Frame[] = [];
  for (let k = 0; k <= n; k++) f.push({ t: t0 + k * 16, pts: at(k / n) });
  f.push({ t: t0 + (n + 1) * 16, pts: {} });
  return f;
}
const sum = (out: GestureOut[], kind: GestureOut["kind"], key: string): number =>
  out.filter((o) => o.kind === kind).reduce((s, o) => s + ((o as unknown as Record<string, number>)[key] ?? 0), 0);
const c0 = { x: 200, y: 400 };

describe("Spec 21 — touch gestures", () => {
  test("MOB-05: one moving finger pans; two classify as pinch, twist or tilt and keep that class", () => {
    const pan = play(gesture(20, (k) => ({ 1: { x: 100 + 80 * k, y: 300 } })));
    expect(pan.classes).toContain("pan");
    expect(pan.out.some((o) => o.kind === "tap")).toBe(false);

    const pinch = play(gesture(20, (k) => two(c0, 100 + 120 * k, 0.3)));
    expect(new Set(pinch.classes.filter((c) => c !== "none" && c !== "pending"))).toEqual(new Set(["pinch"]));
    expect(sum(pinch.out, "pinch", "factor")).toBeGreaterThan(0);

    const twist = play(gesture(20, (k) => two(c0, 160, 0.2 + 0.8 * k)));
    expect(new Set(twist.classes.filter((c) => c !== "none" && c !== "pending"))).toEqual(new Set(["twist"]));

    const tilt = play(gesture(20, (k) => two({ x: c0.x, y: c0.y - 120 * k }, 150, 0)));
    expect(new Set(tilt.classes.filter((c) => c !== "none" && c !== "pending"))).toEqual(new Set(["tilt"]));

    // The class is decided within the first 10 px of movement, and none before it.
    const early = play(gesture(40, (k) => two(c0, 100 + 200 * k, 0)));
    const firstPinch = early.classes.indexOf("pinch");
    // spacing grows 5 px a frame: 10 px is reached at frame 2
    expect(firstPinch).toBe(2);
    expect(early.classes[1]).toBe("pending");
  });

  test("MOB-05: a pinch with a few degrees of incidental rotation doesn't turn the camera", () => {
    // spread from 120 to 300 px while turning 6°, drifting a little
    const g = play(gesture(30, (k) => two({ x: c0.x + 4 * k, y: c0.y - 3 * k }, 120 + 180 * k, 0.4 + (6 * Math.PI) / 180 * k)));
    expect(g.out.some((o) => o.kind === "twist" || o.kind === "tilt")).toBe(false);
    // and the zoom is the full spread: the product of the steps is 300 / 120
    const f = g.out.filter((o) => o.kind === "pinch").reduce((p, o) => p * (o as { factor: number }).factor, 1);
    expect(f).toBeCloseTo(300 / 120, 6);
  });

  test("MOB-05: lifting one finger of a locked gesture doesn't start a pan", () => {
    const f: Frame[] = [];
    for (let k = 0; k <= 10; k++) f.push({ t: k * 16, pts: two(c0, 100 + 10 * k, 0) });
    for (let k = 1; k <= 10; k++) f.push({ t: 160 + k * 16, pts: { 1: { x: 150 + 10 * k, y: 400 } } });
    f.push({ t: 400, pts: {} });
    const g = play(f);
    expect(g.classes).not.toContain("pan");
    expect(g.classes.at(-1)).toBe("none");
  });

  test("MOB-06: a short, still touch is a tap; anything longer or larger never taps", () => {
    const tap = play([
      { t: 0, pts: { 1: { x: 50, y: 60 } } },
      { t: 80, pts: { 1: { x: 53, y: 62 } } },
      { t: 120, pts: {} },
      { t: 120 + TOUCH.doubleTapTime + 1, pts: {} },
    ]);
    const taps = tap.out.filter((o) => o.kind === "tap");
    expect(taps).toHaveLength(1);
    expect(taps[0]).toMatchObject({ at: { x: 53, y: 62 } });
    // the tap waits out the double-tap window
    expect(play([{ t: 0, pts: { 1: { x: 50, y: 60 } } }, { t: 120, pts: {} }, { t: 120 + TOUCH.doubleTapTime - 10, pts: {} }]).out.filter((o) => o.kind === "tap")).toHaveLength(0);

    const long = play([{ t: 0, pts: { 1: { x: 50, y: 60 } } }, { t: TOUCH.tapTime + 20, pts: {} }, { t: 2000, pts: {} }]);
    expect(long.out.some((o) => o.kind === "tap" || o.kind === "doubletap")).toBe(false);
    const moved = play([{ t: 0, pts: { 1: { x: 50, y: 60 } } }, { t: 50, pts: { 1: { x: 50 + TOUCH.tapSlop + 1, y: 60 } } }, { t: 60, pts: { 1: { x: 50, y: 60 } } }, { t: 100, pts: {} }, { t: 2000, pts: {} }]);
    expect(moved.out.some((o) => o.kind === "tap" || o.kind === "doubletap")).toBe(false);
    const twoFinger = play([{ t: 0, pts: two(c0, 100, 0) }, { t: 60, pts: {} }, { t: 2000, pts: {} }]);
    expect(twoFinger.out.some((o) => o.kind === "tap" || o.kind === "doubletap")).toBe(false);
  });

  test("MOB-06: a double tap flies to the point and doesn't also pin", () => {
    const g = play([
      { t: 0, pts: { 1: { x: 300, y: 500 } } },
      { t: 70, pts: {} },
      { t: 200, pts: { 1: { x: 310, y: 505 } } },
      { t: 260, pts: {} },
      { t: 2000, pts: {} },
    ]);
    expect(g.out.filter((o) => o.kind === "tap")).toHaveLength(0);
    const d = g.out.filter((o) => o.kind === "doubletap");
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ at: { x: 310, y: 505 } });
    // too far apart: two single taps
    const apart = play([
      { t: 0, pts: { 1: { x: 300, y: 500 } } },
      { t: 70, pts: {} },
      { t: 200, pts: { 1: { x: 300 + TOUCH.doubleTapSlop + 5, y: 500 } } },
      { t: 260, pts: {} },
      { t: 2000, pts: {} },
    ]);
    expect(apart.out.filter((o) => o.kind === "tap")).toHaveLength(2);
  });

  test("MOB-07: twist, tilt and three-finger drag change the camera as the turn, tilt and height keys do", () => {
    const cam = { x: 0, y: 80, z: 0 };
    const target = { x: 0, y: 0, z: -300 };
    const close = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => {
      expect(a.x).toBeCloseTo(b.x, 6);
      expect(a.y).toBeCloseTo(b.y, 6);
      expect(a.z).toBeCloseTo(b.z, 6);
    };
    /** Apply a gesture's outputs to the camera, step by step. */
    const apply = (out: GestureOut[]) => {
      let s = { camera: cam, target };
      for (const o of out) s = touchCameraStep(o as TouchCameraStep, s.camera, s.target);
      return s;
    };
    /** Hold keys for `secs`, at 60 frames a second (the renderer's per-frame turn and flyStep). */
    const keys = (secs: number, yaw: number, pitch: number, up: number) => {
      let s = { camera: cam, target };
      const n = 600;
      const dt = secs / n;
      for (let k = 0; k < n; k++) {
        const t = lookStep(s.camera, s.target, yaw * CAMERA.turnRate * dt, pitch * CAMERA.turnRate * dt);
        s = { camera: s.camera, target: t };
        if (up) s = flyStep({ ...NO_KEYS, up: up > 0, down: up < 0 }, dt, s.camera, s.target);
      }
      return s;
    };

    // twist 0.6 rad clockwise on screen = ← held 0.6 / turn rate seconds
    const th = 0.6;
    const twist = play(gesture(30, (k) => two(c0, 180, 0.1 + th * k)));
    expect(sum(twist.out, "twist", "yaw")).toBeCloseTo(th, 9);
    close(apply(twist.out).target, keys(th / CAMERA.turnRate, 1, 0, 0).target);

    // two fingers up 100 px = mouse-look up by 100 px = E held for the matching time
    const tilt = play(gesture(30, (k) => two({ x: c0.x, y: c0.y - 100 * k }, 150, 0)));
    const pitch = 100 * CAMERA.turnPerPixel;
    expect(sum(tilt.out, "tilt", "pitch")).toBeCloseTo(pitch, 9);
    close(apply(tilt.out).target, keys(pitch / CAMERA.turnRate, 0, 1, 0).target);

    // three fingers up 300 px = ↑ held 1.5 s (height alone: the camera has the same position)
    const three = (k: number): Record<number, Pt> => ({ 1: { x: 100, y: 500 - 300 * k }, 2: { x: 160, y: 510 - 300 * k }, 3: { x: 220, y: 505 - 300 * k } });
    const h = play(gesture(30, three));
    expect(new Set(h.classes.filter((c) => c !== "none" && c !== "pending"))).toEqual(new Set(["height"]));
    expect(sum(h.out, "height", "seconds")).toBeCloseTo(300 / TOUCH.heightPxPerSecond, 9);
    const one = touchCameraStep({ kind: "height", seconds: 300 / TOUCH.heightPxPerSecond }, cam, target);
    close(one.camera, flyStep({ ...NO_KEYS, up: true }, 300 / TOUCH.heightPxPerSecond, cam, target).camera);
    expect(apply(h.out).camera.y).toBeGreaterThan(cam.y);
  });
});

describe("Spec 21 — exports", () => {
  const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
  test("MOB-16: exports share a file where the browser can, else download it, with the same bytes", async () => {
    const text = '{"a":1,"é":"✓"}';
    let shared: File | null = null;
    let downloaded: Blob | null = null;
    const nav = {
      canShare: (d: { files?: File[] }) => !!d.files?.length,
      share: async (d: { files?: File[] }) => {
        shared = d.files![0]!;
      },
    };
    const dl = (_name: string, b: Blob) => {
      downloaded = b;
    };
    await exportFile("run.json", text, "application/json", { nav, download: dl, preferShare: true });
    expect(shared).not.toBeNull();
    expect(downloaded).toBeNull();
    expect(shared!.name).toBe("run.json");

    await exportFile("run.json", text, "application/json", { nav: {}, download: dl, preferShare: true });
    expect(downloaded).not.toBeNull();
    expect(await bytes(downloaded!)).toEqual(await bytes(shared!));

    // a mouse keeps the download; a cancelled share does nothing; a failed share downloads
    downloaded = null;
    shared = null;
    await exportFile("run.json", text, "application/json", { nav, download: dl, preferShare: false });
    expect(shared).toBeNull();
    expect(downloaded).not.toBeNull();
    downloaded = null;
    const abort = { ...nav, share: async () => Promise.reject(Object.assign(new Error("x"), { name: "AbortError" })) };
    await exportFile("run.json", text, "application/json", { nav: abort, download: dl, preferShare: true });
    expect(downloaded).toBeNull();
    const fail = { ...nav, share: async () => Promise.reject(Object.assign(new Error("x"), { name: "NotAllowedError" })) };
    await exportFile("run.json", text, "application/json", { nav: fail, download: dl, preferShare: true });
    expect(downloaded).not.toBeNull();
  });
});
