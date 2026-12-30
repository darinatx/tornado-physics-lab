/** The map's own thread (Spec 24, Slice F: the map): plans the town, lays out the tiles one looks at closely and works out how wide the damage is. It ends with the map. */
import type { TornadoParams } from "../types";
import { damageEdges } from "../damageWidth";
import type { DamageEdges } from "../damageWidth";
import { tileMap, townMap } from "./mapData";
import type { TileMapData, TownMapData } from "./mapData";
import type { GeneratedId } from "./townId";
import { wholeTown } from "./whole";
import type { WholeTown } from "./whole";

export type ToMapWorker = { kind: "town"; town: GeneratedId } | { kind: "tile"; i: number; j: number } | { kind: "width"; no: number; params: TornadoParams };
export type FromMapWorker = { kind: "town"; data: TownMapData } | { kind: "tile"; data: TileMapData } | { kind: "width"; no: number; edges: DamageEdges[] };

const port = self as unknown as { postMessage(m: FromMapWorker, transfer?: Transferable[]): void; onmessage: ((e: MessageEvent<ToMapWorker>) => void) | null };
let town: WholeTown | null = null;
port.onmessage = ({ data: m }) => {
  if (m.kind === "town") {
    town = wholeTown(m.town);
    port.postMessage({ kind: "town", data: townMap(town) });
  } else if (m.kind === "tile") port.postMessage({ kind: "tile", data: tileMap(town!, m.i, m.j) });
  else port.postMessage({ kind: "width", no: m.no, edges: damageEdges(m.params) });
};
