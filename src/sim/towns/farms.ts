/** Where the farmsteads stand (Spec 24, Slice D): on open land along the country roads, one in four quarter sections, each a function of its own tile. */
import { FARMS, farmRoom } from "../../config/farms";
import { TILE, TOWN_ROADS, USE } from "../../config/towns";
import { homeStream } from "./home";
import type { TownPlan } from "./plan";
import { farmSite } from "./siteFarm";
import type { Site } from "./sites";
import { doorsOf } from "./tile";
import type { TilePlan } from "./tile";
import { draws, FOR } from "./draws";

interface FarmPlace {
  x: number;
  z: number;
  yaw: number;
}

export class Farms {
  /** By tile. */
  readonly places = new Map<number, FarmPlace>();
  /** The pieces of the plan's land they stand on: lawn and pasture, not fields. */
  readonly land = new Set<number>();

  constructor(
    private readonly p: TownPlan,
    private readonly t: TilePlan,
  ) {
    const { n, q, c, x0, z0, use, access } = p;
    const N = n / q;
    /** Open land, with open land all round it. */
    const open = (a: number, b: number) => {
      for (let v = b - 1; v <= b + 1; v++) for (let u = a - 1; u <= a + 1; u++) if (u >= 0 && v >= 0 && u < n && v < n && use[v * n + u] !== USE.none) return false;
      return true;
    };
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const r = draws(p.number, FOR.sites, 99, i, j);
        if (!r.is(FARMS.share)) continue;
        const spots: (FarmPlace & { cell: number })[] = [];
        const s = r.in(-1, 1) * farmRoom(c);
        for (const [alongZ, a, b, nx, nz] of [[true, i, j, -1, 0], [true, i + 1, j, 1, 0], [false, i, j, 0, -1], [false, i, j + 1, 0, 1]] as const) {
          if (t.roadAt(alongZ, a, b) !== "country") continue;
          for (let e = 0; e < q; e++) {
            const [u, v] = [i * q + (nx > 0 ? q - 1 : nx < 0 ? 0 : e), j * q + (nz > 0 ? q - 1 : nz < 0 ? 0 : e)];
            if (!open(u, v)) continue;
            const mid = (e + 0.5) * c + s;
            const off = TOWN_ROADS.strip.country / 2;
            const x = x0 + i * TILE + (alongZ ? (nx > 0 ? TILE - off : off) : mid);
            const z = z0 + j * TILE + (alongZ ? mid : nz > 0 ? TILE - off : off);
            // (Off what highways keep clear, all of it.)
            if ([0, 60, 130].some((back) => [-60, 0, 60].some((l) => access.cleared.at(x - back * nx + l * nz, z - back * nz + l * nx) < 4))) continue;
            spots.push({ x, z, yaw: Math.atan2(-nx, -nz), cell: v * n + u });
          }
        }
        if (!spots.length) continue;
        const { cell, ...at } = r.of(spots);
        this.places.set(j * N + i, at);
        this.land.add(cell);
      }
  }

  /** The one of a tile. `id`: its house's number. */
  of(i: number, j: number, id: number): Site | null {
    const at = this.places.get((j * this.p.n) / this.p.q + i);
    if (!at) return null;
    return farmSite(draws(this.p.number, FOR.sites, 98, i, j), draws(this.p.number, FOR.sites, 97, i, j), { ...at, id }, (b) => doorsOf(b, homeStream(this.t.number, b.id)));
  }
}
