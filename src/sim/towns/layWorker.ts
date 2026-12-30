/** A thread that lays out a generated town's tiles ahead of the storm (Spec 24, Slice C), so that the sim's own needn't stop for it. */
import type { GeneratedId } from "./townId";
import { wholeTown } from "./whole";
import type { TownTile } from "./whole";
import { sumsOfTile } from "./window";
import type { TileSums } from "./window";

export type ToLayWorker = { town: GeneratedId } | { key: number };
export interface LaidTile {
  key: number;
  tile: TownTile;
  sums: TileSums;
}

const port = self as unknown as { postMessage(m: unknown, transfer?: Transferable[]): void; onmessage: ((e: MessageEvent<ToLayWorker>) => void) | null };
let town: ReturnType<typeof wholeTown>;
port.onmessage = ({ data: m }) => {
  if ("town" in m) {
    town = wholeTown(m.town);
    return;
  }
  const [i, j] = [m.key % town.n, Math.floor(m.key / town.n)];
  const sums = sumsOfTile(town, i, j);
  port.postMessage({ key: m.key, tile: town.tile(i, j), sums } satisfies LaidTile, [sums.foot, sums.front, sums.hFoot, sums.rubble, sums.share, sums.ground].map((a) => a.buffer));
};
