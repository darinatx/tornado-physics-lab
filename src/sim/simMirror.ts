/**
 * The sim in a worker (Spec 08 v1.11): a host that owns the `Sim` and posts what changed each
 * frame, and a main-thread mirror that rebuilds the same town from the seed and applies those
 * changes. The mirror is what the app reads; it never runs physics. Neither side touches a
 * Worker here (simWorker.ts and the app wire them up), so tests connect them directly.
 */
import { SIM_DEFAULTS } from "../config/sim";
import type { BlockBuilding } from "../core/blocks/types";
import { applyFailures, countParts, newFailures, type PartFailure } from "../core/damage/parts";
import type { Building } from "../core/damage/types";
import type { Piece } from "../core/debris/piece";
import type { Framing } from "../core/structure/framing";
import { isRoadMap } from "../core/terrain/paving";
import type { GroundCover, TerrainMsg } from "../core/terrain/roughness";
import { TerrainCache, TerrainSender } from "../core/terrain/roughness";
import { SurfaceCache, SurfaceSender } from "../core/storm/surface";
import { DetailView } from "./detailBackend";
import { GroundTrack, packTile } from "./groundTrack";
import type { TileMsg } from "./groundTrack";
import { FIRST_BLOCK } from "./changes";
import type { Sim } from "./loop";
import { TownHome, isUntouched } from "./towns/home";
import { isGenerated } from "./towns/townId";
import type { TownPlace } from "./towns/townId";
import { wholeTown } from "./towns/whole";
import { createWorld, emptyTown, worldOf } from "./world";
import type { TileThings, World } from "./world";
import type { TownId } from "./mixedTown";
import type { SimFrame, SimSnapshot, TornadoParams } from "./types";

// ---------------------------------------------------------------------------------------------
// Messages

/** Main thread → host. `seq` orders commands; the host echoes the last one it applied. */
export type ToHost =
  | { type: "advance"; dt: number }
  | { type: "setParams"; seq: number; p: Partial<TornadoParams> }
  | { type: "timeScale"; seq: number; k: number }
  | { type: "reset"; seq: number; seed?: number; town?: TownId; middle?: { x: number; z: number } | null }
  | { type: "stop"; seq: number }
  | { type: "focus"; seq: number; p: { x: number; z: number } | null }
  | { type: "autoRepeat"; on: boolean }
  | { type: "report"; id: number; kind: "stop" | "preview" | "current"; preset: string | null }
  | { type: "record"; id: number; index: number; presetId: string; seed: number }
  | { type: "recordStop"; id: number; record: number };

/** A snapshot without the objects the mirror keeps itself (the ground track) or receives once. */
interface SnapMsg extends Omit<SimSnapshot, "terrain" | "groundCover" | "groundTrack"> {
  terrain: TerrainMsg;
}

/** A piece's fixed fields, sent when it first appears (or its shape changes: spilled goods). */
export interface PieceStatic {
  id: number;
  kind: Piece["kind"];
  def: Piece["def"];
  color: number;
  represents: number;
  sourceId: number;
  bornAt: number;
  goods?: number;
  /** Paper or insulation (Spec 04 v3.2). */
  light?: boolean;
}

/** A settled piece, whole: it doesn't move again. */
export type SettledMsg = PieceStatic & { pos: Piece["pos"]; q: Piece["q"]; flags: number };

export interface FrameMsg {
  type: "frame";
  /** Run number: increases at every reset (the mirror rebuilds its town). */
  epoch: number;
  seed: number;
  town: TownId;
  /** A generated town's name, with a run's first frame. */
  place?: TownPlace | null;
  /** Last command applied. */
  seq: number;
  prev: SnapMsg;
  curr: SnapMsg;
  alpha: number;
  /** Ground cover when it changed (else absent). */
  cover?: GroundCover | null;
  /** A generated town's tiles that joined, and what stands in them (Spec 24); everything after them here may be about it. */
  tiles?: TileThings[];
  state: {
    stopped: boolean;
    timeScale: number;
    params: TornadoParams;
    detailFocus: { x: number; z: number } | null;
    detailSpotRadius: number;
    detailStepMs: number;
    detailLagging: boolean;
    mass: { spawned: number; lofted: number; skipped: number; swept: number; leftMap: number; aloft: number; returned: number; offMapAloft: number; untracked: number; light: number; lightSpawned: number; lightLofted: number; lightRested: number; lightOffMap: number; lightUntracked: number };
    cap: number;
  };
  /** Houses and typed buildings (Spec 22) that changed. */
  buildings: [number, HouseMsg][];
  blocks: [number, BlockState][];
  /** Buildings of either kind whose peak wind rose, by number, and the peaks (mph). */
  peaks: { idx: Int32Array; mph: Float64Array };
  /** The tornado at each damage step since the last frame, for closest approaches (`StormPath`). */
  path: Float64Array;
  pieces: { ids: Int32Array; dyn: Float64Array; flags: Uint8Array; added: PieceStatic[] };
  /** Spec 04 v3.0 (Spec 08 v1.15): the aloft pool, when it has stepped since the last frame: ids
   *  and positions in its order, and the pieces new to it (with their orientation). */
  aloft?: { version: number; ids: Int32Array; pos: Float64Array; water: Float32Array; added: (PieceStatic & { q: Piece["q"] })[] };
  settled: { dropped: number; added: SettledMsg[]; version: number; hidden?: number[] };
  detail: {
    version: number;
    added: [number, Framing][];
    removed: number[];
    poses: [number, Float32Array, Uint32Array, number][];
    inspection: [number, { loads: Float32Array; attached: Uint8Array; n: number }][];
    failedAt: [number, [number, { time: number; mph: number; load: number }][]][];
  };
  /** Ground-track tiles, each at most every `SIM_DEFAULTS.trackEvery` frames (v1.27). */
  track: TileMsg[] | null;
  /** Trees whose state changed (Spec 15): indices and TREE_STRIDE floats each. */
  trees: { idx: Int32Array; data: Float32Array } | null;
  /** Power poles and vehicles whose state changed (Spec 23), the same way. */
  poles: { idx: Int32Array; data: Float32Array } | null;
  vehicles: { idx: Int32Array; data: Float32Array } | null;
  /** Debris recordings running: id → pieces recorded. */
  recordings: [number, number][];
  /** The run ended and a report is offered (Spec 16), when that changed. */
  offered?: boolean;
  /** The tornado is over and the run waits for its debris (Spec 16 v1.21): how much is on the move. */
  settling?: number;
}

export type FromHost =
  | FrameMsg
  /** `error`: why it couldn't be built (Spec 16, REP-29). */
  | { type: "report"; id: number; report: unknown; error?: string }
  | { type: "recording"; id: number; recording: unknown };

/** Frames in which every home is looked at once. */
const PUT_AWAY = 60;

const F_RESTING = 1;
const F_HIDDEN = 2;
const F_RIGID = 4;
const F_GROUNDED = 8;
const flagsOf = (p: Piece) => (p.resting ? F_RESTING : 0) | (p.hidden ? F_HIDDEN : 0) | (p.rigid ? F_RIGID : 0) | (p.grounded ? F_GROUNDED : 0);
const staticOf = (p: Piece): PieceStatic => {
  const s: PieceStatic = { id: p.id, kind: p.kind, def: p.def, color: p.color, represents: p.represents, sourceId: p.sourceId, bornAt: p.bornAt };
  if (p.goods !== undefined) s.goods = p.goods;
  if (p.light) s.light = true;
  return s;
};

/** What makes a house's state worth sending again (its drawing and inspector read these). */
function buildingSig(b: Building): number {
  let s = b.rev * 1e6 + b.dod * 1e4 + (b.detail ? 7 : 0) + (b.standIn ? 13 * (b.standIn.rev + 1) : 0) + (b.shift ? 1 : 0) + (b.moving ? 2 : 0);
  for (const v of b.sidingLost) s += v * 3.1;
  for (const v of b.coverLost) s += v * 5.3;
  for (const v of b.holes) s += v * 7.7;
  // A connection that fails in the detail zone changes nothing else here (BL-106).
  if (b.detailFailures) for (const g of b.detailFailures) s += g.count * 11.3;
  return s;
}

/** What changes in a house besides its parts; its layout and capacities are rebuilt from the seed. */
const HOUSE_STATE = ["dod", "rev", "breached", "shift", "slide", "moving", "sidingLost", "coverLost", "holes", "detail", "detailFailures"] as const;
export interface HouseMsg extends Pick<Building, (typeof HOUSE_STATE)[number]> {
  /** Each part's failure, once. */
  failed: PartFailure[];
  /** A detailed house's stand-in: whole the first time, then what changes in it; null: it has none any more. */
  standIn?: Building | { rev: number; failed: PartFailure[] } | null;
}

/** What the mirror has of a house: which parts' failures, and of which stand-in. */
interface HouseSent {
  parts: Uint8Array;
  standIn?: Building;
  standInParts?: Uint8Array;
}

function houseMsg(b: Building, sent: HouseSent): HouseMsg {
  const m = { failed: newFailures(b, sent.parts) } as HouseMsg;
  for (const k of HOUSE_STATE) (m as unknown as Record<string, unknown>)[k] = b[k];
  const s = b.standIn;
  if (s !== sent.standIn) {
    sent.standIn = s;
    if (!s) m.standIn = null;
    else {
      newFailures(s, (sent.standInParts = new Uint8Array(countParts(s))));
      m.standIn = { ...s, impacts: [] };
    }
  } else if (s) m.standIn = { rev: s.rev, failed: newFailures(s, sent.standInParts!) };
  return m;
}

function applyHouse(b: Building, m: HouseMsg): void {
  const { failed, standIn, ...state } = m;
  Object.assign(b, state);
  applyFailures(b, failed);
  if (standIn === null) delete b.standIn;
  else if (standIn && "id" in standIn) b.standIn = standIn;
  else if (standIn) {
    b.standIn!.rev = standIn.rev;
    applyFailures(b.standIn!, standIn.failed);
  }
}

/** What changes in a typed building; its layout is rebuilt from the seed. */
const BLOCK_STATE = ["bayState", "cellState", "crossDown", "frameDown", "anchorDown", "hanging", "bracingDown", "spireDown", "shift", "rolledAt", "dent", "lost", "roofDown", "roofLifted", "log", "dod", "ownDod", "rev", "screen"] as const;
export type BlockState = Pick<BlockBuilding, (typeof BLOCK_STATE)[number]>;
function blockState(b: BlockBuilding): BlockState {
  return Object.fromEntries(BLOCK_STATE.map((k) => [k, b[k]])) as unknown as BlockState;
}

// ---------------------------------------------------------------------------------------------
// Host (worker side)

/** The report and recording makers the host runs (Spec 16, Spec 13), injected by the worker. */
export interface HostServices {
  report?: (kind: "stop" | "preview" | "current", preset: string | null) => unknown;
  /** Each frame: the run may end by itself (the lifecycle); returns whether a report is offered. */
  tick?: (autoRepeat: boolean) => boolean;
  /** Debris the run waits for after the tornado (Spec 16 v1.21), or null when it doesn't. */
  settling?: () => number | null;
  /** Reset: nothing offered. */
  reset?: () => void;
  record?: (index: number, presetId: string, seed: number) => { readonly count: number; stop(): unknown };
}

export class SimHost {
  private epoch = 0;
  private seq = 0;
  private autoRepeat = false;
  private offered = false;
  private terrain = new TerrainSender();
  private surface = new SurfaceSender();
  private lastCover: GroundCover | null | undefined = undefined;
  /** The run whose town the page has been told of. */
  private placeOf = -1;
  /** Each house's signature as last sent, and its parts whose failures the mirror has. */
  private sigs: number[] = [];
  private housesSent = new Map<number, HouseSent>();
  private blockRevs: number[] = [];
  /** How far the world's changes and the storm's path have been read. */
  private changesRead = 0;
  private pathSent = 0;
  private tilesSent = 0;
  /** By piece id: the shape the mirror has of it, and the last frame that held it (frames counted from 1). */
  private known: Piece["def"][] = [];
  private inFrame: number[] = [];
  private frameN = 0;
  private aloftKnown = new Map<number, Piece["def"]>();
  private aloftSent = -1;
  private settledSent = 0;
  private hiddenSent = 0;
  private detailSent = new Map<number, number>();
  private inspSent = new Map<number, unknown>();
  private failSent = new Map<number, number>();
  /** Each ground tile's version last sent, in the order of the track's list. */
  private tileSent: number[] = [];
  private trackVersion = -1;
  /** Until this frame, tiles that changed may still wait for their turn. */
  private trackUntil = 0;
  private track: GroundTrack | null = null;
  private last: SimFrame;
  private readonly recordings = new Map<number, { readonly count: number; stop(): unknown }>();

  constructor(
    readonly sim: Sim,
    private readonly services: HostServices = {},
  ) {
    this.last = sim.advance(0);
    this.newRun();
  }

  private newRun(): void {
    this.epoch++;
    this.terrain.reset();
    this.surface.reset();
    this.lastCover = undefined;
    this.sigs = this.sim.world.buildings.map((b) => (isUntouched(b) ? 0 : buildingSig(b)));
    this.tilesSent = 0;
    this.blockRevs = this.sim.world.blocks.map((b) => b.rev);
    this.housesSent.clear();
    this.changesRead = 0;
    this.pathSent = 0;
    this.known = [];
    this.inFrame = [];
    this.aloftKnown.clear();
    this.aloftSent = -1;
    this.settledSent = 0;
    this.hiddenSent = 0;
    this.detailSent.clear();
    this.inspSent.clear();
    this.failSent.clear();
    this.tileSent = [];
    this.trackVersion = -1;
    this.track = null;
  }

  /** Apply one message; returns a reply for reports and recordings, a frame after an advance. */
  handle(m: ToHost): FromHost | null {
    const sim = this.sim;
    if ("seq" in m) this.seq = m.seq;
    switch (m.type) {
      case "advance":
        this.last = sim.advance(m.dt);
        if (this.services.tick) {
          const on = this.services.tick(this.autoRepeat);
          if (on !== this.offered) {
            this.offered = on;
            this.offerChanged = true;
          }
        }
        return this.frame();
      case "setParams":
        sim.setParams(m.p);
        return null;
      case "timeScale":
        sim.setTimeScale(m.k);
        return null;
      case "reset":
        sim.reset(m.seed, m.town, m.middle);
        this.services.reset?.();
        if (this.offered) {
          this.offered = false;
          this.offerChanged = true;
        }
        this.last = sim.advance(0);
        this.newRun();
        return null;
      case "stop":
        sim.stop();
        return null;
      case "focus":
        sim.setDetailFocus(m.p);
        return null;
      case "autoRepeat":
        this.autoRepeat = m.on;
        return null;
      case "report": {
        let report: unknown = null;
        let error: string | undefined;
        try {
          report = this.services.report?.(m.kind, m.preset) ?? null;
        } catch (e) {
          error = (e as Error).message;
          console.error(e);
        }
        if (m.kind === "stop" && !this.offered) {
          this.offered = true;
          this.offerChanged = true;
        }
        return { type: "report", id: m.id, report, ...(error !== undefined ? { error } : {}) };
      }
      case "record":
        if (this.services.record) this.recordings.set(m.id, this.services.record(m.index, m.presetId, m.seed));
        return null;
      case "recordStop": {
        const r = this.recordings.get(m.record);
        this.recordings.delete(m.record);
        return { type: "recording", id: m.id, recording: r ? r.stop() : null };
      }
    }
  }
  private offerChanged = false;

  private snap(s: SimSnapshot): SnapMsg {
    const { groundTrack: _t, groundCover: _c, terrain, ...rest } = s;
    return { ...rest, tornado: this.surface.pack(rest.tornado), terrain: this.terrain.pack(terrain) };
  }

  /** What changed since the last frame, for the mirror. Typed arrays are fresh (transferable). */
  frame(): FrameMsg {
    const sim = this.sim;
    const { prev, curr, alpha } = this.last;
    const { world } = sim;
    const { town } = sim;
    const tiles = isGenerated(town) ? world.tiles.slice(this.tilesSent).map(({ i, j }): TileThings => {
      const { homes, blocks, trees, poles, cars } = wholeTown(town).tile(i, j);
      return { i, j, homes, blocks, trees, poles, cars };
    }) : [];
    this.tilesSent = world.tiles.length;
    // Buildings that changed.
    const buildings: FrameMsg["buildings"] = [];
    const blocks: FrameMsg["blocks"] = [];
    for (const i of world.changes.since(this.changesRead)) {
      if (i >= FIRST_BLOCK) {
        const j = i - FIRST_BLOCK;
        const b = world.blocks[j]!;
        if (b.rev === (this.blockRevs[j] ?? 0)) continue;
        this.blockRevs[j] = b.rev;
        blocks.push([j, blockState(b)]);
        continue;
      }
      const b = world.buildings[i]!;
      const g = buildingSig(b);
      if (g === (this.sigs[i] ?? 0)) continue;
      this.sigs[i] = g;
      let sent = this.housesSent.get(i);
      if (!sent) this.housesSent.set(i, (sent = { parts: new Uint8Array(countParts(b)) }));
      buildings.push([i, houseMsg(b, sent)]);
    }
    this.changesRead = world.changes.end;
    const path = world.path.since(this.pathSent);
    this.pathSent = world.path.length;
    // Pieces in the pool.
    const P = sim.debris.pieces;
    const ids = new Int32Array(P.length);
    const dyn = new Float64Array(P.length * 7);
    const flags = new Uint8Array(P.length);
    const added: PieceStatic[] = [];
    const now = ++this.frameN;
    const { known, inFrame } = this;
    for (let k = 0; k < P.length; k++) {
      const p = P[k]!;
      ids[k] = p.id;
      const o = k * 7;
      dyn[o] = p.pos.x;
      dyn[o + 1] = p.pos.y;
      dyn[o + 2] = p.pos.z;
      dyn[o + 3] = p.q[0];
      dyn[o + 4] = p.q[1];
      dyn[o + 5] = p.q[2];
      dyn[o + 6] = p.q[3];
      flags[k] = flagsOf(p);
      // (The mirror drops a piece that isn't in a frame.)
      if (inFrame[p.id] !== now - 1 || known[p.id] !== p.def) {
        known[p.id] = p.def;
        added.push(staticOf(p));
      }
      inFrame[p.id] = now;
    }
    const D = sim.debris;
    // The aloft pool, when it has stepped (every 0.1 s).
    let aloft: FrameMsg["aloft"];
    if (sim.aloftVersion !== this.aloftSent) {
      this.aloftSent = sim.aloftVersion;
      const A = D.aloft;
      const aIds = new Int32Array(A.length);
      const pos = new Float64Array(A.length * 3);
      // each piece's water (Spec 04 v3.3; kg per real object), for the radar
      const water = new Float32Array(A.length);
      const aAdded: (PieceStatic & { q: Piece["q"] })[] = [];
      const aSeen = new Map<number, Piece["def"]>();
      for (let k = 0; k < A.length; k++) {
        const p = A[k]!;
        aIds[k] = p.id;
        pos[3 * k] = p.pos.x;
        pos[3 * k + 1] = p.pos.y;
        pos[3 * k + 2] = p.pos.z;
        if (p.water) water[k] = p.water;
        if (this.aloftKnown.get(p.id) !== p.def) aAdded.push({ ...staticOf(p), q: [...p.q] as Piece["q"] });
        aSeen.set(p.id, p.def);
      }
      this.aloftKnown = aSeen;
      aloft = { version: sim.aloftVersion, ids: aIds, pos, water, added: aAdded };
    }
    // Settled pieces: append-only, dropped from the front when full.
    const total = D.settledDropped + D.settled.length;
    const from = Math.max(0, this.settledSent - D.settledDropped);
    const sAdded: SettledMsg[] = [];
    for (let k = from; k < D.settled.length; k++) {
      const p = D.settled[k]!;
      sAdded.push({ ...staticOf(p), pos: { ...p.pos }, q: [...p.q] as Piece["q"], flags: flagsOf(p) });
    }
    this.settledSent = total;
    const hidden = D.settledHidden.slice(this.hiddenSent);
    this.hiddenSent += hidden.length;
    // Detailed houses.
    const V = sim.detail;
    const dAdded: [number, Framing][] = [];
    const removed: number[] = [];
    const poses: [number, Float32Array, Uint32Array, number][] = [];
    for (const i of [...this.detailSent.keys()]) {
      if (!V.houses.has(i)) {
        removed.push(i);
        this.detailSent.delete(i);
        this.inspSent.delete(i);
        this.failSent.delete(i);
      }
    }
    for (const [i, h] of V.houses) {
      const v = V.houseVersion.get(i) ?? 0;
      if (!this.detailSent.has(i)) dAdded.push([i, h.framing]);
      if (this.detailSent.get(i) !== v) {
        poses.push([i, h.poses.slice(), V.stamps.get(i)!.slice(), v]);
        this.detailSent.set(i, v);
      }
    }
    const inspection: FrameMsg["detail"]["inspection"] = [];
    for (const [i, x] of V.inspection)
      if (this.inspSent.get(i) !== x) {
        this.inspSent.set(i, x);
        inspection.push([i, { loads: x.loads.slice(), attached: x.attached.slice(), n: x.n }]);
      }
    const failedAt: FrameMsg["detail"]["failedAt"] = [];
    for (const [i, m] of V.failedAt)
      if (this.failSent.get(i) !== m.size) {
        this.failSent.set(i, m.size);
        failedAt.push([i, [...m]]);
      }
    // Ground track tiles that changed: they take turns, a new one doesn't wait (the mirror's list keeps the order they were made in).
    const T = curr.groundTrack;
    let track: FrameMsg["track"] = null;
    if (T !== this.track || T.version !== this.trackVersion || now < this.trackUntil) {
      if (T !== this.track || T.version !== this.trackVersion) this.trackUntil = now + SIM_DEFAULTS.trackEvery;
      if (T !== this.track) this.tileSent = [];
      this.track = T;
      this.trackVersion = T.version;
      const tiles: TileMsg[] = [];
      const [had, every] = [this.tileSent, SIM_DEFAULTS.trackEvery];
      // (Their turns come by their number: only those whose turn it is are looked at.)
      for (let k = (every - (now % every)) % every; k < had.length; k += every) {
        const t = T.list[k]!;
        if (had[k] === t.version) continue;
        had[k] = t.version;
        tiles.push(packTile(t, false));
      }
      for (const t of T.list.slice(had.length)) {
        had.push(t.version);
        tiles.push(packTile(t, true));
      }
      if (tiles.length) track = tiles;
    }
    const msg: FrameMsg = {
      type: "frame",
      epoch: this.epoch,
      seed: sim.seed,
      town: sim.town,
      seq: this.seq,
      prev: this.snap(prev),
      curr: this.snap(curr),
      alpha,
      state: {
        stopped: sim.stopped,
        timeScale: sim.timeScale,
        params: { ...sim.params },
        detailFocus: sim.detailFocus,
        detailSpotRadius: sim.detailSpotRadius,
        detailStepMs: sim.detailStepMs,
        detailLagging: sim.detailLagging,
        mass: { spawned: D.massSpawned, lofted: D.massLofted, skipped: D.massSkipped, swept: D.massSwept, leftMap: D.massLeftMap, aloft: D.massAloft, returned: D.massReturned, offMapAloft: D.massOffMapAloft, untracked: D.massUntracked, light: D.massLight, lightSpawned: D.massLightSpawned, lightLofted: D.massLightLofted, lightRested: D.massLightRested, lightOffMap: D.massLightOffMap, lightUntracked: D.massLightUntracked },
        cap: D.cap,
      },
      buildings,
      blocks,
      peaks: world.drainPeaks(),
      path,
      trees: world.trees?.drain() ?? null,
      poles: world.poles?.drain() ?? null,
      vehicles: world.vehicles?.drain() ?? null,
      pieces: { ids, dyn, flags, added },
      ...(aloft ? { aloft } : {}),
      settled: { dropped: D.settledDropped, added: sAdded, version: D.settledVersion, ...(hidden.length ? { hidden } : {}) },
      detail: { version: V.version, added: dAdded, removed, poses, inspection, failedAt },
      track,
      recordings: [...this.recordings].map(([id, r]) => [id, r.count]),
    };
    if (curr.groundCover !== this.lastCover) {
      this.lastCover = curr.groundCover;
      // (A whole town's roads are asked, not listed: the page draws them from its tiles.)
      const { paving, land: _l, ...rest } = curr.groundCover ?? {};
      msg.cover = paving && isRoadMap(paving) ? (rest as GroundCover) : curr.groundCover;
    }
    if (this.placeOf !== this.epoch) {
      this.placeOf = this.epoch;
      msg.place = sim.place;
    }
    if (tiles.length) msg.tiles = tiles;
    if (this.offerChanged) {
      this.offerChanged = false;
      msg.offered = this.offered;
    }
    const settling = this.autoRepeat ? null : (this.services.settling?.() ?? null);
    if (settling !== null) msg.settling = settling;
    return msg;
  }
}

/** The buffers a frame message can hand over instead of copying. */
export function transferables(m: FromHost): Transferable[] {
  if (m.type !== "frame") return [];
  const out: ArrayBuffer[] = [m.peaks.idx.buffer, m.peaks.mph.buffer, m.path.buffer, m.pieces.ids.buffer, m.pieces.dyn.buffer, m.pieces.flags.buffer] as ArrayBuffer[];
  if (m.aloft) out.push(m.aloft.ids.buffer as ArrayBuffer, m.aloft.pos.buffer as ArrayBuffer, m.aloft.water.buffer as ArrayBuffer);
  for (const t of [m.trees, m.poles, m.vehicles]) if (t) out.push(t.idx.buffer as ArrayBuffer, t.data.buffer as ArrayBuffer);
  for (const [, p, s] of m.detail.poses) out.push(p.buffer as ArrayBuffer, s.buffer as ArrayBuffer);
  for (const t of m.track ?? []) {
    out.push(t.data);
    if (t.cover) out.push(t.cover.buffer as ArrayBuffer);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Mirror (main thread)

/** What the app reads of the sim (Spec 08 v1.11): `Sim`'s reading side, and its commands. */
export type AppSim = Pick<
  Sim,
  "advance" | "setParams" | "setTimeScale" | "reset" | "stop" | "stopped" | "time" | "params" | "snapshot" | "timeScale" | "world" | "detail" | "detailFocus" | "setDetailFocus" | "detailSpotRadius" | "detailStepMs" | "detailLagging" | "debris" | "dt" | "seed" | "aloftVersion" | "town" | "place"
>;

type Command = Extract<ToHost, { seq: number }>;
type Unsequenced<T> = T extends unknown ? Omit<T, "seq"> : never;

export class SimMirror implements AppSim {
  readonly dt = SIM_DEFAULTS.dt;
  private readonly maxFrameDt = SIM_DEFAULTS.maxFrameDt;
  private epoch = 0;
  private hostSeq = 0;
  private nextSeq = 1;
  private sent: Command[] = [];
  private busy = false;
  private pending = 0;
  private terrain = new TerrainCache();
  private surface = new SurfaceCache();
  private cover: GroundCover | null = null;
  private track!: GroundTrack;
  private frameNow: SimFrame | null = null;
  private host!: FrameMsg["state"];
  private hostSeed: number;
  private hostTown: TownId = "mixed";
  /** What the town is called, as soon as it stands. */
  place: TownPlace | null = null;
  private townWorld!: World;
  /** How far round the homes `putAway` has come. */
  private looked = 0;
  private readonly byId = new Map<number, Piece>();
  private readonly pool: Piece[] = [];
  private readonly aloftById = new Map<number, Piece>();
  private readonly aloftList: Piece[] = [];
  private aloftVer = 0;
  private readonly settledList: Piece[] = [];
  private settledHidden: number[] = [];
  private settledDroppedN = 0;
  private settledVer = 0;
  private readonly view = new DetailView();
  private nextId = 1;
  private readonly waiting = new Map<number, (v: unknown) => void>();
  private readonly recs = new Map<number, { count: number }>();
  /** The first frame has arrived. */
  readonly ready: Promise<void>;
  private resolveReady!: () => void;
  /** Called when the host offers a report (the run ended), or withdraws it. */
  onOffer: ((on: boolean) => void) | null = null;
  /** After the tornado: how much debris the run still waits for (Spec 16 v1.21), else null. */
  settling: number | null = null;

  constructor(
    private readonly post: (m: ToHost) => void,
    seed: number = SIM_DEFAULTS.seed,
  ) {
    this.hostSeed = seed;
    this.ready = new Promise((r) => (this.resolveReady = r));
  }

  // --- receiving

  receive(m: FromHost | { type: "error"; message: string }): void {
    if (m.type === "error") {
      console.error(`sim worker: ${m.message}`);
      return;
    }
    if (m.type === "report" || m.type === "recording") {
      const r = this.waiting.get(m.id);
      this.waiting.delete(m.id);
      if (m.type === "report" && m.error !== undefined) r?.(Promise.reject(new Error(m.error)));
      else r?.(m.type === "report" ? m.report : m.recording);
      return;
    }
    this.apply(m);
    this.busy = false;
    if (this.pending > 0) this.flush();
  }

  /** A generated town's homes whose parts nobody has asked for in a while are folded up here too: some of them are looked at in each frame. */
  private putAway(): void {
    const { buildings: B, tiles } = this.townWorld;
    if (!tiles.length) return;
    for (let k = Math.ceil(B.length / PUT_AWAY); k > 0; k--) (B[this.looked++ % B.length] as TownHome).idle();
  }

  private apply(m: FrameMsg): void {
    if (m.epoch !== this.epoch) {
      // A new run: the same town, rebuilt from its seed.
      this.epoch = m.epoch;
      this.hostSeed = m.seed;
      this.hostTown = m.town;
      this.townWorld = isGenerated(m.town) ? worldOf(emptyTown(m.town, null)) : createWorld(m.seed, true, undefined, undefined, undefined, undefined, m.town);
      this.looked = 0;
      this.byId.clear();
      this.pool.length = 0;
      this.aloftById.clear();
      this.aloftList.length = 0;
      this.settledList.length = 0;
      this.settledDroppedN = 0;
      this.settledHidden = [];
      this.view.clear();
      this.terrain = new TerrainCache();
      this.surface = new SurfaceCache();
      this.track = new GroundTrack(m.cover ?? { base: "farmland", rects: [] });
    }
    this.hostSeq = m.seq;
    this.sent = this.sent.filter((c) => c.seq > m.seq);
    this.host = m.state;
    if (m.cover !== undefined) this.cover = m.cover;
    if (m.place !== undefined) this.place = m.place;
    const { buildings: B, blocks: K, path, altered } = this.townWorld;
    for (const t of m.tiles ?? []) this.townWorld.join(t);
    for (const [i, h] of m.buildings) {
      const b = B[i]!;
      if (b instanceof TownHome && !b.altered) {
        b.altered = true;
        altered.homes.push(b);
        altered.at.push(i);
      }
      applyHouse(b, h);
    }
    this.putAway();
    for (const [i, b] of m.blocks) Object.assign(K[i]!, b);
    const { idx, mph } = m.peaks;
    for (let k = 0; k < idx.length; k++) (B[idx[k]!] ?? K[idx[k]! - FIRST_BLOCK]!).peakMph = mph[k]!;
    path.receive(m.path);
    // Pieces, in the pool's order.
    for (const s of m.pieces.added) {
      const had = this.byId.get(s.id);
      if (had) Object.assign(had, s);
      else this.byId.set(s.id, mirrorPiece(s));
    }
    const { ids, dyn, flags } = m.pieces;
    this.pool.length = ids.length;
    for (let k = 0; k < ids.length; k++) {
      // (Nearly every piece is where it was in the pool.)
      const at = this.pool[k];
      const p = at?.id === ids[k] ? at! : this.byId.get(ids[k]!)!;
      const o = k * 7;
      p.pos.x = dyn[o]!;
      p.pos.y = dyn[o + 1]!;
      p.pos.z = dyn[o + 2]!;
      p.q[0] = dyn[o + 3]!;
      p.q[1] = dyn[o + 4]!;
      p.q[2] = dyn[o + 5]!;
      p.q[3] = dyn[o + 6]!;
      setFlags(p, flags[k]!);
      this.pool[k] = p;
    }
    if (this.byId.size !== ids.length) {
      const live = new Set(ids);
      for (const id of [...this.byId.keys()]) if (!live.has(id)) this.byId.delete(id);
    }
    // The aloft pool, as of its last step.
    if (m.aloft) {
      for (const s of m.aloft.added) {
        const p = mirrorPiece(s);
        p.q = [...s.q] as Piece["q"];
        this.aloftById.set(s.id, p);
      }
      const { ids: aIds, pos, water } = m.aloft;
      this.aloftList.length = aIds.length;
      const up = new Set<number>();
      for (let k = 0; k < aIds.length; k++) {
        const p = this.aloftById.get(aIds[k]!)!;
        up.add(p.id);
        p.pos.x = pos[3 * k]!;
        p.pos.y = pos[3 * k + 1]!;
        p.pos.z = pos[3 * k + 2]!;
        if (water[k]) p.water = water[k]!;
        this.aloftList[k] = p;
      }
      if (this.aloftById.size !== up.size) for (const id of [...this.aloftById.keys()]) if (!up.has(id)) this.aloftById.delete(id);
      this.aloftVer = m.aloft.version;
    }
    // Settled pieces.
    const S = m.settled;
    for (const s of S.added) {
      const p = mirrorPiece(s);
      p.pos = { ...s.pos };
      p.q = [...s.q] as Piece["q"];
      setFlags(p, s.flags);
      this.settledList.push(p);
    }
    const drop = S.dropped - this.settledDroppedN;
    if (drop > 0) this.settledList.splice(0, drop);
    this.settledDroppedN = S.dropped;
    for (const n of S.hidden ?? []) {
      this.settledHidden.push(n);
      if (n >= S.dropped) this.settledList[n - S.dropped]!.hidden = true;
    }
    this.settledVer = S.version;
    // Detailed houses.
    const V = this.view;
    const d = m.detail;
    for (const i of d.removed) V.remove(i);
    for (const [i, framing] of d.added) V.add(i, B[i]!, framing);
    for (const [i, poses, stamps, v] of d.poses) {
      const h = V.houses.get(i);
      if (!h) continue;
      h.poses.set(poses);
      V.stamps.get(i)!.set(stamps);
      V.houseVersion.set(i, v);
    }
    for (const [i, x] of d.inspection) V.inspection.set(i, x);
    for (const [i, list] of d.failedAt) V.failedAt.set(i, new Map(list));
    V.version = d.version;
    // Trees.
    if (m.trees) this.townWorld.trees?.receive(m.trees.idx, m.trees.data);
    if (m.poles) this.townWorld.poles?.receive(m.poles.idx, m.poles.data);
    if (m.vehicles) this.townWorld.vehicles?.receive(m.vehicles.idx, m.vehicles.data);
    // Ground track.
    if (m.track) this.track.receive(m.track);
    for (const [id, count] of m.recordings) {
      const r = this.recs.get(id);
      if (r) r.count = count;
    }
    if (m.offered !== undefined) this.onOffer?.(m.offered);
    this.settling = m.settling ?? null;
    // Snapshots.
    const snap = (s: SnapMsg): SimSnapshot =>
      Object.freeze({ ...s, tornado: this.surface.resolve(s.tornado), terrain: this.terrain.resolve(s.terrain), groundCover: this.cover, groundTrack: this.track });
    const prev = snap(m.prev);
    const curr = snap(m.curr);
    this.frameNow = { prev, curr, alpha: m.alpha };
    if (this.epoch === m.epoch) this.resolveReady();
  }

  // --- pacing

  private flush(): void {
    const dt = Math.min(this.pending, this.maxFrameDt);
    this.pending = 0;
    this.busy = true;
    this.post({ type: "advance", dt });
  }

  /** Hand the real time since the last frame to the host (Spec 08 v1.11) and return the newest
   *  frame it has posted. Never waits. */
  advance(realDtSeconds: number): SimFrame {
    this.pending += Math.min(Math.max(realDtSeconds, 0), this.maxFrameDt);
    if (!this.busy) this.flush();
    if (!this.frameNow) throw new Error("no frame from the sim yet: await ready first");
    return this.frameNow;
  }

  // --- commands

  private command(c: Unsequenced<Command>): void {
    const m = { ...c, seq: this.nextSeq++ } as Command;
    this.sent.push(m);
    this.post(m);
  }
  setParams(p: Partial<TornadoParams>): void {
    this.command({ type: "setParams", p: { ...p } });
  }
  setTimeScale(k: number): void {
    this.command({ type: "timeScale", k });
  }
  reset(seed?: number, town?: TownId, middle?: { x: number; z: number } | null): void {
    this.command({ type: "reset", ...(seed === undefined ? {} : { seed }), ...(town ? { town } : {}), ...(middle === undefined ? {} : { middle }) });
  }
  stop(): void {
    this.command({ type: "stop" });
  }
  setDetailFocus(p: { x: number; z: number } | null): void {
    this.command({ type: "focus", p: p ? { x: p.x, z: p.z } : null });
  }
  setAutoRepeat(on: boolean): void {
    this.post({ type: "autoRepeat", on });
  }

  /** A storm report built in the worker (Spec 16). `stop` ends the run first. */
  report(kind: "stop" | "preview" | "current", preset: string | null): Promise<unknown> {
    const id = this.nextId++;
    if (kind === "stop") this.stop();
    this.post({ type: "report", id, kind, preset });
    return new Promise((r) => this.waiting.set(id, r));
  }

  /** Record the debris reaching house `index` (Spec 13), in the worker. */
  record(index: number, presetId: string, seed: number): { readonly count: number; stop(): Promise<unknown> } {
    const record = this.nextId++;
    const h = { count: 0 };
    this.recs.set(record, h);
    this.post({ type: "record", id: record, index, presetId, seed });
    return {
      get count() {
        return h.count;
      },
      stop: () => {
        this.recs.delete(record);
        const id = this.nextId++;
        this.post({ type: "recordStop", id, record });
        return new Promise((r) => this.waiting.set(id, r));
      },
    };
  }

  // --- reading: the host's values, with commands it hasn't applied yet laid over them

  private overlay(): { stopped: boolean; timeScale: number; params: TornadoParams; detailFocus: { x: number; z: number } | null } {
    let { stopped, timeScale, params, detailFocus } = this.host;
    for (const c of this.sent) {
      if (c.type === "setParams") params = { ...params, ...c.p };
      else if (c.type === "timeScale") timeScale = Math.max(0, c.k);
      else if (c.type === "stop") stopped = true;
      else if (c.type === "reset") stopped = false;
      else if (c.type === "focus") detailFocus = c.p;
    }
    return { stopped, timeScale, params, detailFocus };
  }
  get stopped(): boolean {
    return this.overlay().stopped;
  }
  /** A reset is on its way to the host (the frames still show the old run). */
  get resetting(): boolean {
    return this.sent.some((c) => c.type === "reset");
  }
  get timeScale(): number {
    return this.overlay().timeScale;
  }
  get params(): Readonly<TornadoParams> {
    return this.overlay().params;
  }
  get detailFocus(): { x: number; z: number } | null {
    return this.overlay().detailFocus;
  }
  get detailSpotRadius(): number {
    return this.host.detailSpotRadius;
  }
  get detailStepMs(): number {
    return this.host.detailStepMs;
  }
  get detailLagging(): boolean {
    return this.host.detailLagging;
  }
  get seed(): number {
    return this.hostSeed;
  }
  /** The town asked for last (a reset on its way counts). */
  get town(): TownId {
    let t = this.hostTown;
    for (const c of this.sent) if (c.type === "reset" && c.town) t = c.town;
    return t;
  }
  get snapshot(): SimSnapshot {
    return this.frameNow!.curr;
  }
  get time(): number {
    return this.frameNow!.curr.time;
  }
  get world(): Sim["world"] {
    return this.townWorld;
  }
  get detail(): DetailView {
    return this.view;
  }
  /** Spec 04 v3.0: bumped when the aloft pool's positions arrive (every 0.1 s of sim time). */
  get aloftVersion(): number {
    return this.aloftVer;
  }
  get debris(): AppSim["debris"] {
    const self = this;
    const mass = this.host.mass;
    return {
      pieces: this.pool,
      get stats() {
        return self.frameNow!.curr.debris as AppSim["debris"]["stats"];
      },
      cap: this.host.cap,
      settled: this.settledList,
      settledDropped: this.settledDroppedN,
      settledVersion: this.settledVer,
      settledHidden: this.settledHidden,
      massSpawned: mass.spawned,
      massLofted: mass.lofted,
      massSkipped: mass.skipped,
      massSwept: mass.swept,
      massLeftMap: mass.leftMap,
      massBySource: new Map(),
      aloft: this.aloftList,
      massAloft: mass.aloft,
      massReturned: mass.returned,
      massOffMapAloft: mass.offMapAloft,
      massUntracked: mass.untracked,
      massLight: mass.light,
      massLightSpawned: mass.lightSpawned,
      massLightLofted: mass.lightLofted,
      massLightRested: mass.lightRested,
      massLightOffMap: mass.lightOffMap,
      massLightUntracked: mass.lightUntracked,
    };
  }
}

function mirrorPiece(s: PieceStatic): Piece {
  return {
    ...s,
    pos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    q: [0, 0, 0, 1],
    spin: 1,
    resting: false,
    snagged: false,
    snagDir: null,
    restedAt: Infinity,
    maxWindMet: 0,
    liftOn: true,
    liftRoll: 0,
    gust: { x: 0, y: 0, z: 0 },
  };
}

function setFlags(p: Piece, f: number): void {
  p.resting = (f & F_RESTING) !== 0;
  p.hidden = (f & F_HIDDEN) !== 0 || undefined;
  p.rigid = (f & F_RIGID) !== 0 || undefined;
  p.grounded = (f & F_GROUNDED) !== 0 || undefined;
}
