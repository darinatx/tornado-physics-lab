/**
 * Touch gestures on the 3D view (Spec 21 v1.2, MOB-05 to MOB-07).
 *
 * `GestureTracker` is pure: finger positions over time in, camera actions and taps out. One
 * finger pans (OrbitControls does the panning itself; the tracker only tells pans from taps);
 * two classify by their first `TOUCH.lock` px of movement into pinch, twist or tilt and keep
 * that class until every finger has lifted; three are a height drag. `touchCameraStep` turns a
 * twist, tilt or height step into the same camera change the keys make. `bindTouch` feeds the
 * page's touch pointers to a tracker and its outputs to the view.
 */
import { CAMERA, TOUCH } from "../config/render";
import type { Vec3 } from "../core/math/vec";
import { touchCameraStep, type TouchCameraStep } from "../render/cameraFly";

export { touchCameraStep };

export interface Pt {
  x: number;
  y: number;
}

/** What the tracker is doing: "pending" until a touch is a pan, a tap or a two-finger class. */
export type GestureClass = "none" | "pending" | "pan" | "pinch" | "twist" | "tilt" | "height";

export type GestureOut =
  | TouchCameraStep
  /** One finger started sliding (OrbitControls pans). */
  | { kind: "pan" }
  | { kind: "tap"; at: Pt }
  | { kind: "doubletap"; at: Pt };

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const angle = (a: Pt, b: Pt) => Math.atan2(b.y - a.y, b.x - a.x);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const mean = (ps: Pt[]): Pt => ({ x: ps.reduce((s, p) => s + p.x, 0) / ps.length, y: ps.reduce((s, p) => s + p.y, 0) / ps.length });

export class GestureTracker {
  /** The current gesture's class (MOB-05). */
  gesture: GestureClass = "none";
  private fingers = new Map<number, Pt>();
  /** The gesture's fingers in order of landing, and the most that were down at once. */
  private order: number[] = [];
  private most = 0;
  private start = 0;
  private first: Pt = { x: 0, y: 0 };
  private moved = 0;
  /** Two fingers: their positions when the second landed, and when last applied. */
  private from: [Pt, Pt] | null = null;
  private last: [Pt, Pt] | null = null;
  /** Three fingers: the mean height last applied. */
  private lastMeanY = 0;
  /** A tap waiting out the double-tap window. */
  private pendingTap: { at: Pt; t: number } | null = null;

  /** Whether the gesture has had two or more fingers (one left over mustn't pan). */
  get multi(): boolean {
    return this.most >= 2;
  }

  down(id: number, p: Pt, t: number): GestureOut[] {
    const out = this.tick(t);
    this.fingers.set(id, { ...p });
    this.order.push(id);
    const n = this.fingers.size;
    this.most = Math.max(this.most, n);
    if (n === 1) {
      this.gesture = "pending";
      this.start = t;
      this.first = { ...p };
      this.moved = 0;
    } else if (n === 2 && (this.gesture === "pending" || this.gesture === "pan")) {
      const pair = this.pair();
      this.gesture = "pending";
      this.from = [{ ...pair[0] }, { ...pair[1] }];
      this.last = [{ ...pair[0] }, { ...pair[1] }];
    } else if (n === 3 && this.gesture === "pending") {
      this.gesture = "height";
      this.lastMeanY = mean([...this.fingers.values()]).y;
    }
    return out;
  }

  move(id: number, p: Pt, _t: number): GestureOut[] {
    const f = this.fingers.get(id);
    if (!f) return [];
    f.x = p.x;
    f.y = p.y;
    const n = this.fingers.size;
    if (this.most === 1) {
      this.moved = Math.max(this.moved, dist(p, this.first));
      if (this.gesture === "pending" && this.moved >= TOUCH.tapSlop) {
        this.gesture = "pan";
        return [{ kind: "pan" }];
      }
      return [];
    }
    if (this.gesture === "height") {
      if (n < 3) return [];
      const y = mean([...this.fingers.values()]).y;
      const dy = y - this.lastMeanY;
      this.lastMeanY = y;
      return dy ? [{ kind: "height", seconds: -dy / TOUCH.heightPxPerSecond }] : [];
    }
    if (n !== 2 || !this.from || !this.last) return [];
    const [a, b] = this.pair();
    if (this.gesture === "pending") {
      const [a0, b0] = this.from;
      const d0 = dist(a0, b0);
      const spread = Math.abs(dist(a, b) - d0);
      const arc = (Math.abs(wrap(angle(a, b) - angle(a0, b0))) * d0) / 2;
      const lift = Math.abs(mean([a, b]).y - mean([a0, b0]).y);
      const big = Math.max(spread, arc, lift);
      if (big < TOUCH.lock) return [];
      this.gesture = big === spread ? "pinch" : big === arc ? "twist" : "tilt";
    }
    const [la, lb] = this.last;
    this.last = [{ ...a }, { ...b }];
    switch (this.gesture) {
      case "pinch": {
        const d0 = dist(la, lb);
        return d0 > 0 ? [{ kind: "pinch", factor: dist(a, b) / d0, mid: mean([a, b]) }] : [];
      }
      case "twist":
        return [{ kind: "twist", yaw: wrap(angle(a, b) - angle(la, lb)) }];
      case "tilt":
        return [{ kind: "tilt", pitch: -(mean([a, b]).y - mean([la, lb]).y) * CAMERA.turnPerPixel }];
      default:
        return [];
    }
  }

  up(id: number, p: Pt, t: number): GestureOut[] {
    if (!this.fingers.has(id)) return [];
    this.move(id, p, t);
    this.fingers.delete(id);
    const out: GestureOut[] = [];
    if (this.fingers.size === 0) {
      if (this.most === 1 && this.moved < TOUCH.tapSlop && t - this.start <= TOUCH.tapTime) {
        const prev = this.pendingTap;
        if (prev && t - prev.t <= TOUCH.doubleTapTime && dist(prev.at, p) <= TOUCH.doubleTapSlop) {
          this.pendingTap = null;
          out.push({ kind: "doubletap", at: { ...p } });
        } else {
          if (prev) out.push({ kind: "tap", at: prev.at });
          this.pendingTap = { at: { ...p }, t };
        }
      }
      this.reset();
    }
    return out;
  }

  /** A finger the browser took away (a system gesture): it ends the gesture without a tap. */
  cancel(id: number): void {
    this.fingers.delete(id);
    if (this.fingers.size === 0) this.reset();
    else this.most = Math.max(this.most, 2); // what's left mustn't tap
  }

  /** Release a tap whose double-tap window has passed. */
  tick(t: number): GestureOut[] {
    const p = this.pendingTap;
    if (p && t - p.t > TOUCH.doubleTapTime) {
      this.pendingTap = null;
      return [{ kind: "tap", at: p.at }];
    }
    return [];
  }

  private pair(): [Pt, Pt] {
    const ids = this.order.filter((i) => this.fingers.has(i)).slice(0, 2);
    return [this.fingers.get(ids[0]!)!, this.fingers.get(ids[1]!)!];
  }

  private reset(): void {
    this.gesture = "none";
    this.order = [];
    this.most = 0;
    this.from = null;
    this.last = null;
  }
}

/** What the touch binding needs from the renderer. */
export interface TouchView {
  /** Apply a pinch, twist, tilt or height step to the camera. */
  touchCamera(o: TouchCameraStep): void;
  /** Fly halfway to a point, looking at it (double tap). */
  flyTo(p: Vec3): void;
  pick(ndcX: number, ndcY: number): Vec3 | null;
  /** While a multi-finger gesture is on, one finger left mustn't pan. */
  setTouchPanLocked(locked: boolean): void;
}

/** The event a touch tap sends on the view's host, for the probe, the detail spot and the lab. */
export const TAP_EVENT = "sim-tap";
export type TapDetail = { clientX: number; clientY: number };

/** Feed the host's touch pointers to a tracker and its outputs to the view (Spec 21). Taps go out
 *  as `TAP_EVENT` on the host; a mouse is left to the existing handlers. */
export function bindTouch(host: HTMLElement, view: TouchView): GestureTracker {
  const tracker = new GestureTracker();
  let timer = 0;
  const handle = (out: GestureOut[]) => {
    for (const o of out) {
      if (o.kind === "tap") host.dispatchEvent(new CustomEvent<TapDetail>(TAP_EVENT, { detail: { clientX: o.at.x, clientY: o.at.y } }));
      else if (o.kind === "doubletap") {
        const r = host.getBoundingClientRect();
        const p = view.pick(((o.at.x - r.left) / r.width) * 2 - 1, -((o.at.y - r.top) / r.height) * 2 + 1);
        if (p) view.flyTo(p);
      } else if (o.kind !== "pan") view.touchCamera(o);
    }
    view.setTouchPanLocked(tracker.multi);
  };
  const touch = (e: PointerEvent) => e.pointerType === "touch";
  host.addEventListener("pointerdown", (e) => touch(e) && handle(tracker.down(e.pointerId, { x: e.clientX, y: e.clientY }, e.timeStamp)));
  host.addEventListener("pointermove", (e) => touch(e) && handle(tracker.move(e.pointerId, { x: e.clientX, y: e.clientY }, e.timeStamp)));
  host.addEventListener("pointerup", (e) => {
    if (!touch(e)) return;
    handle(tracker.up(e.pointerId, { x: e.clientX, y: e.clientY }, e.timeStamp));
    clearTimeout(timer);
    timer = window.setTimeout(() => handle(tracker.tick(performance.now())), TOUCH.doubleTapTime + 20);
  });
  host.addEventListener("pointercancel", (e) => {
    if (!touch(e)) return;
    tracker.cancel(e.pointerId);
    handle([]);
  });
  return tracker;
}
