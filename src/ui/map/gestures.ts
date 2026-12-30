/**
 * What a hand does on the map (Spec 24, TOWN-27): drag the map or slide two fingers, which only moves it; drag the path or one of its ends; a clear pinch,
 * which zooms. A gesture stays what it began as. Pure: pointers and wheel steps in, what to do out.
 */
import { TOWN_MAP as M } from "../../config/townMap";

export type PathPart = "path" | "start" | "end";
export type MapAct =
  | { do: "slide"; dx: number; dy: number }
  | { do: "zoom"; x: number; y: number; k: number }
  /** The pointer has gone so far from where it took hold of the path. */
  | { do: "pull"; part: PathPart; dx: number; dy: number }
  /** The path was let go of; `moved`: elsewhere than it was. */
  | { do: "drop"; moved: boolean };

interface Finger {
  x: number;
  y: number;
}

export class MapGestures {
  private readonly fingers = new Map<number, Finger>();
  /** The path in hand: which part, by which finger, from where. */
  private held: { part: PathPart; id: number; x: number; y: number; moved: boolean } | null = null;
  /** Two fingers: how far apart they were, how far they have slid together, and what that has turned out to be. */
  private two: { apart: number; slid: number; is: "open" | "slide" | "pinch"; x: number; y: number; k: number } | null = null;
  private wheeling: { is: "open" | "slide" | "pinch"; sum: number; last: number } = { is: "open", sum: 0, last: -Infinity };

  /** `at`: which part of the path lies under a place on the page. */
  constructor(private readonly at: (x: number, y: number, finger: boolean) => PathPart | null) {}

  /** Is the path in someone's hand? */
  get holding(): PathPart | null {
    return this.held?.part ?? null;
  }

  down(id: number, x: number, y: number, finger: boolean): void {
    this.fingers.set(id, { x, y });
    if (this.held) return;
    if (this.fingers.size === 1) {
      const part = this.at(x, y, finger);
      if (part) this.held = { part, id, x, y, moved: false };
    } else if (this.fingers.size === 2) this.begin();
  }
  private begin(): void {
    const [a, b] = [...this.fingers.values()] as [Finger, Finger];
    this.two = { apart: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), slid: 0, is: "open", x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, k: 1 };
  }

  move(id: number, x: number, y: number): MapAct[] {
    const f = this.fingers.get(id);
    if (!f) return [];
    const [dx, dy] = [x - f.x, y - f.y];
    Object.assign(f, { x, y });
    const h = this.held;
    if (h) {
      if (h.id !== id) return [];
      h.moved ||= Math.hypot(x - h.x, y - h.y) >= M.still;
      return h.moved ? [{ do: "pull", part: h.part, dx: x - h.x, dy: y - h.y }] : [];
    }
    const t = this.two;
    if (!t) return dx || dy ? [{ do: "slide", dx, dy }] : [];
    if (this.fingers.size !== 2) return [];
    const [a, b] = [...this.fingers.values()] as [Finger, Finger];
    const [mx, my] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
    const out: MapAct[] = [{ do: "slide", dx: mx - t.x, dy: my - t.y }];
    t.slid += Math.hypot(mx - t.x, my - t.y);
    [t.x, t.y] = [mx, my];
    const k = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) / t.apart;
    if (t.is === "open") {
      if (Math.abs(Math.log(k)) > M.pinch) [t.is, t.k] = ["pinch", k];
      else if (t.slid > M.slide) t.is = "slide";
    } else if (t.is === "pinch") {
      out.push({ do: "zoom", x: mx, y: my, k: k / t.k });
      t.k = k;
    }
    return out;
  }

  up(id: number): MapAct[] {
    this.fingers.delete(id);
    const h = this.held;
    if (h?.id === id) {
      this.held = null;
      // (Fingers still down go on as nothing.)
      this.fingers.clear();
      return [{ do: "drop", moved: h.moved }];
    }
    this.two = null;
    if (this.fingers.size === 2) this.begin();
    return [];
  }

  /** A step of a mouse's wheel or a trackpad: sliding moves the map; `pinch`: the browser says two fingers pinch. */
  wheel(dx: number, dy: number, pinch: boolean, x: number, y: number, time: number): MapAct[] {
    if (this.held) return [];
    const w = this.wheeling;
    if (time - w.last > M.rest) Object.assign(w, { is: "open", sum: 0 });
    w.last = time;
    if (w.is === "open") {
      if (!pinch) w.is = "slide";
      else if (Math.abs((w.sum += dy)) > M.pinchWheel) w.is = "pinch";
      else return [];
    }
    if (w.is === "slide") return pinch ? [] : [{ do: "slide", dx: -dx, dy: -dy }];
    return pinch ? [{ do: "zoom", x, y, k: Math.exp(-Math.max(-60, Math.min(60, dy)) * 0.012) }] : [];
  }
}
