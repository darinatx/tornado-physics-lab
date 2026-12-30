/** A thread that lays the ground round a town planned by hand (handLand.ts), once, and ends. */
import { landParts } from "./handLand";
import type { HandTown, LandPart } from "./handLand";

const port = self as unknown as { postMessage(m: LandPart | null, transfer?: Transferable[]): void; onmessage: ((e: MessageEvent<HandTown>) => void) | null; close(): void };
port.onmessage = (e) => {
  for (const part of landParts(e.data)) {
    // (The far rows still need a tile's smaller levels after it is sent: copies go.)
    const sent: LandPart = part.kind === "near" ? { ...part, colors: part.colors.map((c) => c.slice()) } : part;
    port.postMessage(sent, [...sent.colors.map((c) => c.buffer as ArrayBuffer), ...(sent.kind === "near" ? [sent.ground.buffer as ArrayBuffer] : [])]);
  }
  port.postMessage(null);
  port.close();
};
