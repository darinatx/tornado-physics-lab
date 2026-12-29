/**
 * The homes of a town whose tiles join one by one (Spec 24, Slice C), by place: what the hit tests ask. A question about a tile that hasn't
 * joined is an error, whatever the answer: it is counted, and the alarm for impossible values reads the count (Spec 08, SIM-18).
 */
import { LIGHT } from "../../config/debris";
import type { Building } from "../../core/damage/types";
import { CITY, containsPoint } from "../city";
import type { Neighborhood } from "../city";
import type { WholeTown } from "./whole";

const NONE: readonly Building[] = [];
const cellOf = (v: number) => Math.floor(v / CITY.cell);
const keyOf = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);

export class HomeGrid implements Neighborhood {
  readonly buildings: Building[] = [];
  /** Questions about places in tiles that hadn't joined, and the first of them. */
  missed = 0;
  firstMissed: { x: number; z: number } | null = null;
  private readonly cells = new Map<number, Building[]>();
  private readonly joined: Uint8Array;

  /** `town`: the town the tiles are of (null: nobody watches the questions, the page's copy). */
  constructor(private readonly town: WholeTown | null) {
    this.joined = new Uint8Array(town ? town.n * town.n : 0);
  }

  /** Tile (i, j) has joined with these homes. */
  join(i: number, j: number, homes: readonly Building[]): void {
    if (this.town) this.joined[this.town.key(i, j)] = 1;
    for (const b of homes) {
      this.buildings.push(b);
      const r = Math.hypot(b.width, b.depth) / 2 + 3;
      for (let a = cellOf(b.x - r); a <= cellOf(b.x + r); a++)
        for (let c = cellOf(b.z - r); c <= cellOf(b.z + r); c++) {
          const k = keyOf(a, c);
          const l = this.cells.get(k);
          if (l) l.push(b);
          else this.cells.set(k, [b]);
        }
    }
  }

  readonly near = (x: number, z: number, y = 0): readonly Building[] => {
    if (y > LIGHT.houseTop) return NONE;
    const { town } = this;
    if (town) {
      const { i, j } = town.at(x, z);
      const k = town.key(i, j);
      if (k >= 0 && !this.joined[k]) {
        this.missed++;
        this.firstMissed ??= { x, z };
      }
    }
    return this.cells.get(keyOf(cellOf(x), cellOf(z))) ?? NONE;
  };

  readonly buildingAt = (x: number, z: number): Building | null => this.near(x, z).find((b) => containsPoint(b, x, z)) ?? null;
}
