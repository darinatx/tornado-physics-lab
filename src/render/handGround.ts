/** The land round a hand-made town on its way to the picture: a thread lays it out (handLand.ts), and it goes to the graphics card a few parts a picture. */
import type { Building } from "../core/damage/types";
import type { TreeSpec } from "../core/trees/tree";
import type { BlockBuilding } from "../core/blocks/types";
import { CITY } from "../sim/city";
import { GroundColors } from "./groundLook";
import type { HandTown, LandPart } from "./handLand";
import type { SendTexels } from "./uploads";

/** Parts sent in one picture at most. */
const TAKE = 4;

/** What the land follows from, of the town as it was built. */
export function handTownOf(homes: readonly Building[], blocks: readonly Pick<BlockBuilding, "x" | "z" | "type">[], trees: readonly TreeSpec[]): HandTown {
  const at = (setting: TreeSpec["setting"]) => trees.filter((t) => t.setting === setting).flatMap((t) => [t.x, t.z]);
  return {
    half: CITY.extent / 2,
    homes: homes.map(({ id, x, z, yaw, lot }) => ({ id, x, z, yaw, lot })),
    rows: at("belt"),
    groves: at("grove"),
    works: blocks.filter((b) => b.type === "warehouse" || b.type === "metalBuilding").flatMap((b) => [b.x, b.z]),
  };
}

export class HandGround {
  readonly ground: GroundColors;
  /** 1 once all of it is there; until then the picture has its mean colors. */
  readonly landOn = { value: 0 };
  private worker: Worker | null = null;
  private parts: LandPart[] = [];
  private laid = false;

  constructor(
    send: SendTexels,
    private readonly town: HandTown,
    private readonly make: () => Worker = () => new Worker(new URL("./landWorker.ts", import.meta.url), { type: "module" }),
  ) {
    this.ground = new GroundColors(send);
    this.lay();
  }
  private lay(): void {
    this.worker?.terminate();
    [this.parts, this.laid, this.landOn.value] = [[], false, 0];
    this.worker = this.make();
    this.worker.onmessage = (e: MessageEvent<LandPart | null>) => {
      if (e.data) this.parts.push(e.data);
      else [this.laid, this.worker] = [true, null];
    };
    this.worker.onerror = (e) => console.error("land worker:", e.message);
    this.worker.postMessage(this.town);
  }
  /** Before each picture. */
  update(): void {
    for (const p of this.parts.splice(0, TAKE)) {
      if (p.kind === "near") this.ground.putNear(p.i, p.j, p.ground, p.colors);
      else this.ground.putFarRow(p.j, p.colors);
    }
    if (this.laid && !this.parts.length) this.landOn.value = 1;
  }
  /** After a lost graphics context. */
  restored(): void {
    this.ground.restored();
    this.lay();
  }
  dispose(): void {
    this.worker?.terminate();
    this.ground.dispose();
  }
}
