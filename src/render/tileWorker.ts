/** A thread that lays out a generated town's tiles and makes ready what is drawn of them (Spec 24, Slice C). */
import { wholeTown } from "../sim/towns/whole";
import type { GeneratedId } from "../sim/towns/townId";
import { buffersOf, TilePacker } from "./tilePack";

export type TileAsk = { kind: "block"; bi: number; bj: number } | { kind: "full"; i: number; j: number };
/** `head`: send the town's head too. */
export type ToTileWorker = { kind: "town"; town: GeneratedId; head: boolean } | TileAsk;

const port = self as unknown as { postMessage(m: unknown, transfer?: Transferable[]): void; onmessage: ((e: MessageEvent<ToTileWorker>) => void) | null };
let packer: TilePacker | null = null;
port.onmessage = (e) => {
  const m = e.data;
  if (m.kind === "town") {
    packer = new TilePacker(wholeTown(m.town));
    if (m.head) port.postMessage(packer.head());
    return;
  }
  const made = packer!.make(m);
  port.postMessage(made, buffersOf(made));
};
