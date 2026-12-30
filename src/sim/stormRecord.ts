/**
 * Storm record (Spec 16): what the run did, kept for the storm report. Observes the sim through
 * its taps and snapshot and never changes it (REP-02).
 *
 * - the track, every second;
 * - the true-wind swath: the peak ground-relative 10 m wind in 10 m cells, sampled at the damage
 *   rate within the radius where the wind can reach EF0;
 * - per building: the 10 m peak at its center, its roof-height peak, closest approach, DOD
 *   history and failures;
 * - debris: launches, landings, pieces lofted or carried off the map, impacts.
 */
import { REPORT } from "../config/report";
import { DAMAGE_RANGE_RMAX } from "../config/buildings";
import type { ConstructionClass, Part } from "../config/buildings";
import type { BlockTypeId } from "../config/blockTypes";
import type { DiId } from "../config/damageIndicators";
import { MS_PER_MPH } from "../config/units";
import { allFailures } from "../core/damage/building";
import type { Building, MissileInfo, QueuedImpact, SurfaceKind } from "../core/damage/types";
import { isLead } from "../core/blocks/layout";
import { buildingLosses } from "../core/blocks/rating";
import type { BlockBuilding } from "../core/blocks/types";
import type { Piece } from "../core/debris/piece";
import { efRating } from "../core/wind/efScale";
import type { EFRating } from "../core/wind/efScale";
import { peakGroundSpeed } from "../core/wind/peak";
import type { TornadoState } from "../core/wind/types";
import { carriedFactors, carriedWeight, inflowBound, outerReach, overshootFactor, tangentialProfile, windAt } from "../core/wind/windField";
import { vortexFade, vortexSpeedBound } from "../core/wind/subvortex";
import type { Subvortices } from "../core/wind/subvortex";
import { hotZoneWorld, sampleSurface } from "../core/storm/surfaceSample";
import { isField } from "../core/terrain/roughness";
import { FIRST_BLOCK } from "./changes";
import type { Sim } from "./loop";
import type { World } from "./world";
import { grown } from "../core/math/grow";
import { TownHome } from "./towns/home";
import type { PlaceRecord } from "./report/places";
import { isGenerated } from "./towns/townId";
import { wholeTown } from "./towns/whole";
import { vehicleFate } from "./vehicles";
import type { SimSnapshot, TornadoParams } from "./types";
import { waterCapacity } from "../core/debris/wet";
import { PieceLog } from "./pieceLog";

export interface TrackSample {
  /** Sim time (s). */
  t: number;
  x: number;
  z: number;
  /** Compass heading of travel (deg, 0 = north, clockwise). */
  heading: number;
  /** Forward speed (m/s). */
  speed: number;
  vMax: number;
  rMax: number;
  /** Peak ground-relative 10 m wind (m/s), as the EF readout finds it. */
  peak: number;
  ef: EFRating | null;
  phase: string;
}

export interface SwathTile {
  ti: number;
  tj: number;
  /** Peak 10 m wind per cell (m/s; 0 = never reached EF0), index ci + cj·tile. */
  peak: number[];
}

export interface FailureEntry {
  time: number;
  /** Component part (Spec 03) or a detailed house's connection label (Spec 09). */
  part: Part | string;
  index: number;
  /** Load and capacity: Pa for component failures, N for connections, the impact measure for
   *  debris failures. */
  load: number;
  capacity: number;
  /** Roof-height wind when it failed (mph). */
  mph: number;
  /** The wind (net pressure on the part beat its capacity), a debris impact, or a roof bay that
   *  came down because a bearing wall under it fell (no wind load broke it). */
  cause: "wind" | "debris" | "collapse";
  /** Detail-zone connection failure (Spec 09). */
  detail?: true;
  /** A typed building's entries are one per kind of part, at its first failure (Spec 22): how many
   *  went by the end, and of how many. */
  count?: number;
  total?: number;
  /** The block it was part of, where that isn't the building's own type (a school's gym). */
  partOf?: BlockTypeId;
  missile?: MissileInfo;
}

export interface BuildingRecord {
  index: number;
  id: number;
  /** Another building type (Spec 22) and its damage indicator; houses (DI 2) have neither. */
  type?: BlockTypeId;
  di?: DiId;
  x: number;
  z: number;
  cls: ConstructionClass;
  /** Peak ground-relative horizontal wind at 10 m at its center (m/s). */
  peak10: number;
  /** Peak wind at roof height (m/s; Spec 03 `peakMph`). */
  peakRoof: number;
  /** Spec 16 v1.13: the storm's share of the 10 m peak (none without the storm's winds). */
  stormShare?: number;
  /** Closest approach to the core edge (m; negative inside; null if never near). */
  closestEdge: number | null;
  dod: number;
  /** Each DOD change: [time (s), new DOD]. */
  dodHistory: [number, number][];
  firstFail: number | null;
  lastFail: number | null;
  failures: FailureEntry[];
}

export type DebrisFate = "flying" | "landed" | "lofted" | "leftMap" | "removed";

export interface DebrisRecordEntry {
  id: number;
  kind: string;
  /** Source building index (−1 if unknown). */
  source: number;
  /** Mass of one piece (kg) and how many real pieces it stands for. */
  mass: number;
  represents: number;
  /** Launch time and position. */
  t: number;
  x: number;
  z: number;
  /** Highest it went (m), aloft included. */
  maxHeight: number;
  /** Spec 16 v1.12 (REP-20): it was lofted into the storm (Spec 04 v3.0); `fate` says where it is
   *  now: "lofted" (still aloft, or untracked), "flying"/"landed" (it came back down), "leftMap". */
  lofted?: boolean;
  /** How its time aloft ended, as Spec 04 v3.1's ledger counts it: back in the active pool,
   *  carried off the map while aloft, or untracked; absent while it is aloft. */
  aloftEnd?: "returned" | "leftMap" | "untracked";
  fate: DebrisFate;
  /** Where it last came to rest (landed), or where it left the pool. */
  endX: number;
  endZ: number;
  endT: number;
}

/** Spec 16 v1.16 (REP-24): a light piece (paper or insulation, Spec 04 v3.2), from its release. */
export interface LightRecordEntry {
  id: number;
  kind: string;
  /** The house it came from (its id; −1 if none). */
  source: number;
  mass: number;
  represents: number;
  /** Released: when and where. */
  t: number;
  x: number;
  z: number;
  maxHeight: number;
  /** Passed the cloud base (Spec 04 v3.2: counted once). */
  lofted: boolean;
  /** In the air, held at a house, resting in the debris field, off the map, or untracked (the
   *  pool's light budget full). */
  fate: "flying" | "held" | "landed" | "leftMap" | "untracked";
  endX: number;
  endZ: number;
  endT: number;
  /** Spec 16 v1.17 (REP-25): the rain it holds (kg per real object; its most: it doesn't dry),
   *  and the most it can (Spec 04 v3.3). */
  water: number;
  waterMax: number;
}

/** Impacts on one kind of surface, and what they did (Spec 10). Counts are impact events. */
export interface ImpactTally {
  hits: number;
  broke: number;
  perforated: number;
  sidingTorn: number;
  coverTorn: number;
}

export interface ImpactRecord {
  bySurface: Record<SurfaceKind, ImpactTally>;
  /** Impact events per building (index), and the first impact's time (s, null if none). */
  byHouse: number[];
  firstAt: (number | null)[];
}

export interface RunMetadata {
  seed: number;
  preset: string | null;
  params: TornadoParams;
  terrain: string;
  dt: number;
  simTime: number;
  appVersion: string;
  /** Spec file → version in use (Spec 16: read from docs/specs at build time). */
  specs: Record<string, string>;
  /** Spec 16 v1.12 (REP-21): the storm steered the track (Spec 11 v2.0); else a straight track. */
  stormSteered?: boolean;
}

/** Spec 16 v1.19 (REP-27): the town's power poles and vehicles, and what became of them. */
export interface StreetRecord {
  /** Poles in town; those with damage: where, DI 24's DOD, what broke it, when (s), and the wind at its wires (mph). */
  poles: { total: number; damaged: { id: number; x: number; z: number; dod: number; by: string; t: number | null; mph: number }[] };
  /** Vehicles by kind; those that moved: where from, how far (m), how high (m), whether over, and the wind that
   *  first moved it (mph; 0: something hit it). */
  vehicles: { total: Record<string, number>; moved: { id: number; kind: string; x: number; z: number; fate: string; moved: number; rise: number; t: number; mph: number }[] };
}

export interface StormRecord {
  meta: RunMetadata;
  /** The town center the report gives positions from (m). */
  townCenter: { x: number; z: number };
  track: TrackSample[];
  swath: { cell: number; tile: number; tiles: SwathTile[] };
  buildings: BuildingRecord[];
  /** Spec 16 v1.23: a generated town's: `buildings` are those in the tiles the storm came near, not all the town's. */
  near?: true;
  /** Spec 16 v1.26: a generated town's name, and those of the roads round the places its report speaks of. */
  place?: PlaceRecord;
  /** The mixed town's. */
  street?: StreetRecord;
  debris: {
    pieces: DebrisRecordEntry[];
    impacts: ImpactRecord;
    massSpawned: number;
    massLofted: number;
    /** Spec 04 v3.1's ledger at the end (kg): lofted = aloft + returned + off the map + untracked. */
    ledger?: { aloft: number; returned: number; offMap: number; untracked: number };
    /** Spec 16 v1.16 (REP-24): paper and insulation, each piece, and Spec 04 v3.2's light ledger
     *  (kg): spawned = in the air or held + rested + off the map + untracked. */
    light?: { pieces: LightRecordEntry[]; spawned: number; lofted: number; rested: number; air: number; offMap: number; untracked: number };
  };
}

export interface RecorderOptions {
  preset?: string | null;
  appVersion?: string;
  specs?: Record<string, string>;
  townCenter?: { x: number; z: number };
}

const tileKey = (ti: number, tj: number) => (ti + 32768) * 65536 + (tj + 32768);

/**
 * Upper bound on the ground-relative horizontal wind at height z and radius r (m/s): swirl with
 * its overshoot and the smoothest terrain's height factor, the full inflow, and the full carried
 * wind. (Same terms as windAt and windOverField; each bounded from above.)
 */
export function windBound(r: number, s: TornadoState, z: number = REPORT.height, full = false, rFar: number = r): number {
  const R = Math.max(s.rMax, 1e-6);
  const vt = tangentialProfile(r, s.vMax, R, s.alpha, outerReach(s));
  const S = overshootFactor(r, s);
  const hf = z < s.zPeak ? S * Math.pow(Math.max(z / s.zPeak, 1e-6), REPORT.betaMin) : Math.max(S, 1);
  let swirl = Math.hypot(vt * hf, inflowBound(r, s));
  // Spec 01 v3.1: the suction vortices (the parent's weakening on the ring left out, so the bound
  // still falls away from R_max), on the parent's height profile at R_max
  const sv = s.subvortices;
  if (sv && sv.weight > 0) {
    const SR = overshootFactor(R, s);
    const hv = z < s.zPeak ? SR * Math.pow(Math.max(z / s.zPeak, 1e-6), REPORT.betaMin) : Math.max(SR, 1) * vortexFade(z, s.zPeak);
    swirl += s.vMax * hv * vortexSpeedBound(r, sv);
  }
  const V = Math.hypot(s.velocity.x, s.velocity.z);
  if (!s.storm) return swirl + carriedFactors(r, s) * V;
  // Spec 16 v1.13: where the swath keeps a sample (the storm's share at most half), the wind is
  // at most twice the tornado's part, and at most that plus the storm's part
  // the tornado's part falls away from R_max; the storm's, (1 − g)·S, grows outward: over a ring
  // [r, rFar] (r the end nearer R_max) each is at most its value at its own end
  const Bv = swirl + carriedWeight(r, s) * V;
  const all = Bv + (1 - carriedWeight(Math.max(r, rFar), s)) * s.storm.grid.nearMax;
  // `full`: any wind (a building's peak, whatever its share), within 10·R_max of the axis
  return full ? all : Math.min(2 * Bv, all);
}

/** Spec 16 v1.13: the storm's share of the 10 m open-terrain wind w at (x, z), r from the axis. */
export function stormShareAt(r: number, x: number, z: number, w: { x: number; z: number }, s: TornadoState): number {
  if (!s.storm) return 0;
  const w2 = w.x * w.x + w.z * w.z;
  if (!(w2 > 0)) return 0;
  const k = 1 - carriedWeight(r, s);
  if (k <= 0) return 0;
  // e = 1: 10 m over open terrain (the EF basis, REPORT.height)
  const sw = sampleSurface(s.storm, x, z);
  return (k * (sw.x * w.x + sw.z * w.z)) / w2;
}

/** Radius (m) beyond which the 10 m wind can't reach `threshold`: 0 if it can't anywhere. */
export function activeRadius(s: TornadoState, threshold: number = REPORT.threshold, cap = 10): number {
  if (!(s.vMax > 0)) return 0;
  const R = Math.max(s.rMax, 1e-6);
  let peak = 0;
  for (let r = 0; r <= R; r += R / 20) peak = Math.max(peak, windBound(r, s));
  if (peak < threshold) return 0;
  // with the storm's part (growing outward) bounded at the cap, the bound falls with r: the first
  // radius under the threshold is the reach (Spec 16 v1.13)
  for (let r = R; r <= cap * R; r += 0.05 * R) if (windBound(r, s, REPORT.height, false, cap * R) < threshold) return r + 0.05 * R;
  return cap * R;
}

export class StormRecorder {
  private readonly sim: Sim;
  private readonly opts: RecorderOptions;
  private readonly detach: () => void;
  private pass = 0;
  private track: TrackSample[] = [];
  private tiles = new Map<number, Float32Array>();
  private tileOrder: number[] = [];
  /** The houses, then the other building types (Spec 22); a generated town's tile by tile as they join. */
  private sites: { x: number; z: number; dod: number }[] = [];
  /** Where each house and each typed building is among them, and each joined tile's, from and up to. */
  private homeAt: number[] = [];
  private blockAt: number[] = [];
  private places: (readonly [number, number])[] = [];
  /** The runs of them looked at, from and up to: all, or those in the tiles of a generated town that the storm hasn't left behind. */
  private live: (readonly [number, number])[] = [];
  private peak10: Float64Array = new Float64Array(0);
  /** Spec 16 v1.13: the storm's share at each building's peak (NaN: no storm wind recorded). */
  private share: Float64Array = new Float64Array(0);
  private lastDod: Int8Array = new Int8Array(0);
  /** Each site's building record: a building of several blocks has one. */
  private entry: number[] = [];
  private dodHistory: [number, number][][] = [];
  private detailFails: FailureEntry[][] = [];
  private lastVersion = -1;
  /** Debris records by piece id (ids count up from 0 in each run), and whether each was resting
   *  at the last scan. Arrays, not maps: this is read for every piece at every debris step. */
  private pieces = new PieceLog();
  /** Paper and insulation (Spec 04 v3.2), in release order and by id. */
  private light: LightRecordEntry[] = [];
  private lightById = new Map<number, LightRecordEntry>();
  private wasResting: Uint8Array = new Uint8Array(1024);
  /** Damage-rate ticks, and how many of them pass between wind samples. */
  private tick = 0;
  /** Highest piece id recorded, and the sim time of the next full debris scan. */
  private lastId = -1;
  private nextScan = 0;
  private impacts: ImpactRecord = emptyImpacts(0);
  private trackEvery: number;
  /** Bound per ring of REPORT.ring metres, for the current tornado state. */
  private rings = new Float64Array(0);
  private ringsB = new Float64Array(0);

  constructor(sim: Sim, opts: RecorderOptions = {}) {
    this.sim = sim;
    this.opts = opts;
    this.trackEvery = Math.max(1, Math.round(REPORT.trackInterval / sim.dt));
    this.clear();
    this.detach = sim.observe({
      step: () => this.step(),
      reset: () => this.clear(),
      impact: (house, q, _path, piece, time) => this.impact(house, q, piece, time),
      detailFailure: (house, f, time) => {
        (this.detailFails[house] ??= []).push({ time, part: f.label, index: f.con ?? -1, load: f.load, capacity: f.capacity, mph: f.mph, cause: "wind", detail: true });
      },
      debrisStep: () => this.scanDebris(),
      debrisGone: (p, why, time) => {
        const e = this.pieces.get(p.id) ?? this.addPiece(p);
        e.fate = why;
        if (why === "lofted") e.aloft(null);
        e.end(p.pos.x, p.pos.z, time);
        e.maxHeight = Math.max(e.maxHeight, p.pos.y);
      },
      // Spec 04 v3.2: paper and insulation, from release to rest
      debrisLight: (p, why, time) => {
        let e = this.lightById.get(p.id);
        if (!e) {
          e = { id: p.id, kind: p.def.label ?? String(p.kind), source: p.sourceId, mass: p.def.mass, represents: p.represents, t: time, x: p.pos.x, z: p.pos.z, maxHeight: p.pos.y, lofted: false, fate: "flying", endX: p.pos.x, endZ: p.pos.z, endT: time, water: 0, waterMax: waterCapacity(p) };
          this.lightById.set(p.id, e);
          this.light.push(e);
        }
        if (p.pos.y > e.maxHeight) e.maxHeight = p.pos.y;
        e.water = p.water ?? 0;
        if (why === "lofted") e.lofted = true;
        else if (why === "untracked") e.fate = "untracked";
        else if (why === "held") e.fate = "held";
        else if (why === "released") e.fate = "flying";
        else if (why === "rested" || why === "leftMap") {
          e.fate = why === "rested" ? "landed" : "leftMap";
          e.endX = p.pos.x;
          e.endZ = p.pos.z;
          e.endT = time;
        }
      },
      // Spec 04 v3.0: a lofted piece back in the active pool, or carried off the map while aloft
      debrisAloft: (p, why, time) => {
        const e = this.pieces.get(p.id) ?? this.addPiece(p);
        e.aloft(why);
        e.maxHeight = Math.max(e.maxHeight, p.pos.y);
        if (why === "untracked") return;
        e.fate = why === "returned" ? "flying" : "leftMap";
        e.end(p.pos.x, p.pos.z, time);
        if (why === "returned" && p.id < this.wasResting.length) this.wasResting[p.id] = 0;
      },
    });
  }

  /** Stop observing the sim. */
  dispose(): void {
    this.detach();
  }

  private clear(): void {
    const { buildings: B, blocks: K } = this.sim.world;
    this.sites = [...B, ...K];
    this.homeAt = Array.from(B, (_, i) => i);
    this.blockAt = Array.from(K, (_, j) => B.length + j);
    const n = this.sites.length;
    this.live = [[0, n]];
    this.places = [];
    this.track = [];
    this.tiles.clear();
    this.tileOrder = [];
    this.peak10 = new Float64Array(n);
    this.share = new Float64Array(n).fill(NaN);
    this.lastDod = new Int8Array(n);
    this.sites.forEach((b, i) => (this.lastDod[i] = b.dod));
    this.dodHistory = Array.from({ length: n }, () => []);
    this.detailFails = [];
    this.lastVersion = -1;
    this.pieces = new PieceLog(isGenerated(this.sim.town));
    this.light = [];
    this.lightById = new Map();
    this.lastId = -1;
    this.nextScan = 0;
    this.wasResting.fill(0);
    this.tick = 0;
    let entries = 0;
    this.entry = this.sites.map((b) => ("cells" in b && !isLead(b as unknown as BlockBuilding) ? entries - 1 : entries++));
    this.impacts = emptyImpacts(entries);
    this.pass = 0;
    this.sampleTrack(this.sim.snapshot);
  }

  /** A generated town's tiles: the homes of those that joined since are recorded from here on, and those left behind aren't looked at. */
  private follow(): void {
    const { tiles, buildings, blocks } = this.sim.world;
    if (!tiles.length) return;
    // (A tile's homes, then its typed buildings; one of several blocks counts once.)
    const add = (b: Building | BlockBuilding, own: boolean) => {
      this.sites.push(b);
      this.dodHistory.push([]);
      this.entry.push(this.impacts.byHouse.length - (own ? 0 : 1));
      if (!own) return;
      this.impacts.byHouse.push(0);
      this.impacts.firstAt.push(null);
    };
    for (const t of tiles.slice(this.places.length)) {
      const from = this.sites.length;
      for (let i = t.homes[0]; i < t.homes[1]; i++) {
        this.homeAt[i] = this.sites.length;
        add(buildings[i]!, true);
      }
      for (let j = t.blocks[0]; j < t.blocks[1]; j++) {
        this.blockAt[j] = this.sites.length;
        add(blocks[j]!, isLead(blocks[j]!));
      }
      this.places.push([from, this.sites.length]);
    }
    const n = this.sites.length;
    this.peak10 = grown(this.peak10, n);
    this.share = grown(this.share, n, NaN);
    this.lastDod = grown(this.lastDod, n);
    this.live = this.places.filter((_, k) => !tiles[k]!.left);
  }

  /** After each physics step (the sim calls it through its taps). */
  step(): void {
    const snap = this.sim.snapshot;
    if (snap.step % REPORT.sampleEvery === 0) this.follow();
    if (snap.step % this.trackEvery === 0) this.sampleTrack(snap);
    if (snap.step % REPORT.sampleEvery === 0) {
      this.sampleWind(snap);
      this.readDods(snap.time);
    }
  }

  private sampleTrack(snap: SimSnapshot): void {
    const s = snap.tornado;
    // On the EF scale's basis: open-terrain 10 m gusts (Spec 17 v1.1, TERR-25), as the readout.
    const peak = peakGroundSpeed(s, "open");
    this.track.push({
      t: snap.time,
      x: s.center.x,
      z: s.center.z,
      heading: compassOf(s.velocity.x, s.velocity.z),
      speed: Math.hypot(s.velocity.x, s.velocity.z),
      vMax: s.vMax,
      rMax: s.rMax,
      peak,
      ef: s.vMax > 0 ? efRating(peak) : null,
      phase: snap.phase,
    });
  }

  /** The swath and the buildings' 10 m peaks, for this damage step. */
  private sampleWind(snap: SimSnapshot): void {
    const s = snap.tornado;
    if (s.tunnel || !(s.vMax > 0)) return;
    const R = Math.max(s.rMax, 1e-6);
    // Sample as often as the peak needs (Spec 16 v1.5): a fixed point's wind changes only as the
    // core moves past it (the field is steady in the storm's frame, apart from the slow
    // lifecycle), so between samples it misses at most about v·Δt / (2·R_max) of the peak. Keep
    // that under 0.5%: Δt ≤ 0.01·R_max / v, in whole damage steps, at most 8 (~0.27 s).
    const v = Math.hypot(s.velocity.x, s.velocity.z);
    const every0 = Math.max(1, Math.min(REPORT.maxSampleEvery, Math.floor((REPORT.peakMiss * 2 * R) / Math.max(v, 1e-6) / (REPORT.sampleEvery * this.sim.dt))));
    // Spec 16 v1.14: suction vortices (Spec 01 v3.1) sweep a point in about a second, their peak
    // a cusp at r_c: within 2·r_c of one (and its travel to the next damage step) every damage
    // step; beyond that their wind is a smooth tail the passes above catch.
    const sv = s.subvortices;
    const vortices = !!sv && sv.weight > 0;
    if (this.tick++ % every0 !== 0) {
      if (vortices) this.sampleVortices(s, v);
      return;
    }
    const n = this.pass++;
    const reachB = DAMAGE_RANGE_RMAX * R;
    const reachS = activeRadius(s);
    const reach = Math.max(reachB, reachS);
    // Ring bounds: the bound is largest at R_max and falls away on both sides, so a ring's
    // largest value is at the end nearer R_max (or at R_max inside it). 0.1% margin.
    const ring = REPORT.ring;
    const nr = Math.ceil(reach / ring) + 2;
    if (this.rings.length < nr) this.rings = new Float64Array(nr);
    const rings = this.rings;
    for (let k = 0; k < nr; k++) rings[k] = windBound(Math.min(Math.max(R, k * ring), (k + 1) * ring), s, REPORT.height, false, (k + 1) * ring) * 1.001;
    // the buildings' bound: any wind, the storm's share included (Spec 16 v1.13)
    if (this.ringsB.length < nr) this.ringsB = new Float64Array(nr);
    const ringsB = s.storm ? this.ringsB : rings;
    if (s.storm) for (let k = 0; k < nr; k++) ringsB[k] = windBound(Math.min(Math.max(R, k * ring), (k + 1) * ring), s, REPORT.height, true, (k + 1) * ring) * 1.001;
    // every pass out to the suction vortices' sweep, too (Spec 16 v1.14)
    const inner2 = Math.max(1.5 * R, vortices ? sv!.orbitRadius + this.vortexReach(sv!, v) : 0) ** 2;
    const far2 = (3 * R) ** 2;
    const everyAt = (d2: number) => (d2 > far2 ? REPORT.farEvery : d2 > inner2 ? REPORT.outerEvery : 1);
    const p = { x: 0, y: REPORT.height, z: 0 };
    // The EF scale's basis (Spec 16 v1.1): open-terrain 10 m wind, whatever the ground, as the
    // EF readout (Spec 17 v1.1). The roof-height peak (Spec 03) stays the local wind.
    const terrain = "open" as const;
    const thr = REPORT.threshold;

    // Swath cells.
    if (reachS > 0) {
      const C = REPORT.cell;
      const T = REPORT.tile;
      const cx = s.center.x;
      const cz = s.center.z;
      const i0 = Math.floor((cx - reachS) / C);
      const i1 = Math.floor((cx + reachS) / C);
      const j0 = Math.floor((cz - reachS) / C);
      const j1 = Math.floor((cz + reachS) / C);
      const R2 = reachS * reachS;
      let lastKey = NaN;
      let tile: Float32Array | undefined;
      for (let cj = j0; cj <= j1; cj++) {
        const z = (cj + 0.5) * C;
        const dz = z - cz;
        for (let ci = i0; ci <= i1; ci++) {
          const x = (ci + 0.5) * C;
          const dx = x - cx;
          const d2 = dx * dx + dz * dz;
          if (d2 > R2) continue;
          const every = everyAt(d2);
          if (every > 1 && (n + ci + cj) % every !== 0) continue;
          const ti = Math.floor(ci / T);
          const tj = Math.floor(cj / T);
          const k = tileKey(ti, tj);
          if (k !== lastKey) {
            tile = this.tiles.get(k);
            lastKey = k;
          }
          const idx = ci - ti * T + (cj - tj * T) * T;
          const cur = tile ? tile[idx]! : 0;
          const b = rings[Math.floor(Math.sqrt(d2) / ring)]!;
          if (b < thr || b <= cur) continue;
          p.x = x;
          p.z = z;
          const w = windAt(p, s, terrain);
          const v = Math.hypot(w.x, w.z);
          if (v < thr || v <= cur) continue;
          // the tornado's swath: not where the storm's wind made it (Spec 16 v1.13)
          if (s.storm && stormShareAt(Math.sqrt(d2), x, z, w, s) > 0.5) continue;
          if (!tile) {
            tile = new Float32Array(T * T);
            this.tiles.set(k, tile);
            this.tileOrder.push(k);
          }
          tile[idx] = v;
        }
      }
    }

    // Buildings: the 10 m wind at the center, within the damage range or (Spec 16 v1.13) the
    // storm's hot zone, with the storm's share at the peak.
    const B = this.sites;
    const rb2 = reachB * reachB;
    const hz = hotZoneWorld(s.storm);
    const hr2 = hz ? hz.r * hz.r : 0;
    for (const [from, to] of this.live) for (let i = from; i < to; i++) {
      const b = B[i]!;
      const dx = b.x - s.center.x;
      const dz = b.z - s.center.z;
      const d2 = dx * dx + dz * dz;
      const cur = this.peak10[i]!;
      if (d2 > rb2) {
        // in the hot zone only: the storm's wind there changes as slowly as the outer flow's
        if (!hz || (b.x - hz.x) ** 2 + (b.z - hz.z) ** 2 > hr2 || (n + i) % REPORT.farEvery !== 0) continue;
      } else {
        const every = everyAt(d2);
        if (every > 1 && (n + i) % every !== 0) continue;
        if (ringsB[Math.floor(Math.sqrt(d2) / ring)]! <= cur) continue;
      }
      p.x = b.x;
      p.z = b.z;
      const w = windAt(p, s, terrain);
      const v = Math.hypot(w.x, w.z);
      if (v > cur) {
        this.peak10[i] = v;
        if (s.storm) this.share[i] = stormShareAt(Math.sqrt(d2), b.x, b.z, w, s);
      }
    }
  }

  /** How far from a suction vortex's centre a damage step's sample must reach (m): 2·r_c and
   *  its travel to the next damage step (Spec 16 v1.14). */
  private vortexReach(sv: Subvortices, v: number): number {
    return 2 * sv.coreRadius + (sv.omega * sv.orbitRadius + v) * REPORT.sampleEvery * this.sim.dt;
  }

  /**
   * Spec 16 v1.14: between the swath's passes, the cells and buildings within `vortexReach` of a
   * suction vortex, with fresh ring bounds there (their strengths and the life cycle move on).
   */
  private sampleVortices(s: TornadoState, v: number): void {
    const sv = s.subvortices!;
    const reach = this.vortexReach(sv, v);
    const ring = REPORT.ring;
    const thr = REPORT.threshold;
    const lo = Math.max(0, sv.orbitRadius - reach);
    const hi = sv.orbitRadius + reach;
    const k0 = Math.floor(lo / ring);
    const k1 = Math.ceil(hi / ring) + 1;
    const R = Math.max(s.rMax, 1e-6);
    if (this.rings.length <= k1) return; // no full pass yet
    const rings = this.rings;
    for (let k = k0; k <= k1; k++) rings[k] = windBound(Math.min(Math.max(R, k * ring), (k + 1) * ring), s, REPORT.height, false, (k + 1) * ring) * 1.001;
    const ringsB = s.storm ? this.ringsB : rings;
    if (s.storm) for (let k = k0; k <= k1; k++) ringsB[k] = windBound(Math.min(Math.max(R, k * ring), (k + 1) * ring), s, REPORT.height, true, (k + 1) * ring) * 1.001;
    const p = { x: 0, y: REPORT.height, z: 0 };
    const terrain = "open" as const;
    const cx = s.center.x;
    const cz = s.center.z;
    const C = REPORT.cell;
    const T = REPORT.tile;
    const reach2 = reach * reach;
    for (let i = 0; i < sv.count; i++) {
      const X = cx + sv.x[i]!;
      const Z = cz + sv.z[i]!;
      const i0 = Math.floor((X - reach) / C);
      const i1 = Math.floor((X + reach) / C);
      const j0 = Math.floor((Z - reach) / C);
      const j1 = Math.floor((Z + reach) / C);
      let lastKey = NaN;
      let tile: Float32Array | undefined;
      for (let cj = j0; cj <= j1; cj++) {
        const z = (cj + 0.5) * C;
        for (let ci = i0; ci <= i1; ci++) {
          const x = (ci + 0.5) * C;
          if ((x - X) ** 2 + (z - Z) ** 2 > reach2) continue;
          const dx = x - cx;
          const dz = z - cz;
          const d2 = dx * dx + dz * dz;
          const ti = Math.floor(ci / T);
          const tj = Math.floor(cj / T);
          const key = tileKey(ti, tj);
          if (key !== lastKey) {
            tile = this.tiles.get(key);
            lastKey = key;
          }
          const idx = ci - ti * T + (cj - tj * T) * T;
          const cur = tile ? tile[idx]! : 0;
          const b = rings[Math.floor(Math.sqrt(d2) / ring)]!;
          if (b < thr || b <= cur) continue;
          p.x = x;
          p.z = z;
          const w = windAt(p, s, terrain);
          const sp = Math.hypot(w.x, w.z);
          if (sp < thr || sp <= cur) continue;
          if (s.storm && stormShareAt(Math.sqrt(d2), x, z, w, s) > 0.5) continue;
          if (!tile) {
            tile = new Float32Array(T * T);
            this.tiles.set(key, tile);
            this.tileOrder.push(key);
          }
          tile[idx] = sp;
        }
      }
    }
    // buildings within reach of a vortex
    const B = this.sites;
    const ann0 = lo * lo;
    const ann1 = hi * hi;
    for (const [from, to] of this.live) for (let k = from; k < to; k++) {
      const b = B[k]!;
      const dx = b.x - cx;
      const dz = b.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < ann0 || d2 > ann1) continue;
      let near = false;
      for (let i = 0; i < sv.count && !near; i++) near = (dx - sv.x[i]!) ** 2 + (dz - sv.z[i]!) ** 2 <= reach2;
      if (!near) continue;
      const cur = this.peak10[k]!;
      if (ringsB[Math.floor(Math.sqrt(d2) / ring)]! <= cur) continue;
      p.x = b.x;
      p.z = b.z;
      const w = windAt(p, s, terrain);
      const sp = Math.hypot(w.x, w.z);
      if (sp > cur) {
        this.peak10[k] = sp;
        if (s.storm) this.share[k] = stormShareAt(Math.sqrt(d2), b.x, b.z, w, s);
      }
    }
  }

  private readDods(time: number): void {
    const version = this.sim.snapshot.damageVersion;
    if (version === this.lastVersion) return;
    this.lastVersion = version;
    const B = this.sites;
    for (const [from, to] of this.live) for (let i = from; i < to; i++) {
      const d = B[i]!.dod;
      if (d !== this.lastDod[i]) {
        this.lastDod[i] = d;
        this.dodHistory[i]!.push([time, d]);
      }
    }
  }

  private addPiece(p: Piece): PieceLog {
    return this.pieces.add({
      id: p.id,
      kind: p.def.label ?? String(p.kind),
      source: p.sourceId,
      mass: p.def.mass,
      represents: p.represents,
      t: p.bornAt,
      x: p.origin?.x ?? p.pos.x,
      z: p.origin?.z ?? p.pos.z,
      maxHeight: p.pos.y,
      fate: "flying",
      endX: p.pos.x,
      endZ: p.pos.z,
      endT: p.bornAt,
    });
  }

  /** After each debris step: new pieces, heights, and where pieces came to rest. */
  private scanDebris(): void {
    const time = this.sim.snapshot.time;
    const P = this.sim.debris.pieces;
    // Every debris step: the new pieces (appended at the end, ids counting up), so even one that
    // lodges in a house before the next full scan is counted at launch.
    // (Pieces back from aloft, Spec 04 v3.0, join at the end with their old ids: passed over.)
    let top = this.lastId;
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i]!;
      if (p.id > this.lastId) {
        if (!this.pieces.get(p.id)) this.addPiece(p);
        if (p.id > top) top = p.id;
      } else if (!p.rejoined) break;
    }
    this.lastId = top;
    // Every 0.25 s: heights and landings (a resting piece stays where it landed, so reading it
    // later gives the same point; its time is to within the scan interval).
    if (time + 1e-9 < this.nextScan) return;
    this.nextScan = time + REPORT.debrisScan;
    for (let i = 0; i < P.length; i++) {
      const p = P[i]!;
      const id = p.id;
      if (id >= this.wasResting.length) {
        const w = new Uint8Array(Math.max(id + 1, this.wasResting.length * 2));
        w.set(this.wasResting);
        this.wasResting = w;
      }
      const e = this.pieces.get(id) ?? this.addPiece(p);
      if (p.pos.y > e.maxHeight) e.maxHeight = p.pos.y;
      const rest = p.resting || !!p.grounded;
      const was = this.wasResting[id] === 1;
      // Resting then and now: nothing to update.
      if (rest && was) continue;
      if (rest) {
        e.fate = p.hidden ? "removed" : "landed";
        e.end(p.pos.x, p.pos.z, time);
      } else if (e.fate === "landed") e.fate = "flying";
      this.wasResting[id] = rest ? 1 : 0;
    }
    // Heights reached aloft (Spec 04 v3.0).
    for (const p of this.sim.debris.aloft) {
      const e = p.light ? this.lightById.get(p.id) : this.pieces.get(p.id);
      if (e && p.pos.y > e.maxHeight) e.maxHeight = p.pos.y;
    }
  }

  private impact(house: number, q: QueuedImpact, _piece: Piece | null, time: number): void {
    const I = this.impacts;
    const t = I.bySurface[q.surface];
    t.hits++;
    if (q.broke) t.broke++;
    if (q.perforated) t.perforated++;
    if (q.sidingTorn) t.sidingTorn++;
    if (q.coverTorn) t.coverTorn++;
    const at = house < FIRST_BLOCK ? this.homeAt[house] : this.blockAt[house - FIRST_BLOCK];
    const e = at === undefined ? undefined : this.entry[at];
    if (e !== undefined) {
      I.byHouse[e]!++;
      if (I.firstAt[e] === null) I.firstAt[e] = time;
    }
  }

  /** Paper and insulation (Spec 16 v1.16): those still in the pool where they are now. */
  private lightRecord(): NonNullable<StormRecord["debris"]["light"]> {
    const d = this.sim.debris;
    const time = this.sim.snapshot.time;
    for (const p of d.aloft) {
      if (!p.light) continue;
      const e = this.lightById.get(p.id);
      if (!e) continue;
      e.fate = p.held ? "held" : "flying";
      if (p.pos.y > e.maxHeight) e.maxHeight = p.pos.y;
      e.water = p.water ?? 0;
      e.endX = p.pos.x;
      e.endZ = p.pos.z;
      e.endT = time;
    }
    return {
      pieces: this.light.map((e) => ({ ...e })),
      spawned: d.massLightSpawned,
      lofted: d.massLightLofted,
      rested: d.massLightRested,
      air: d.massLight,
      offMap: d.massLightOffMap,
      untracked: d.massLightUntracked,
    };
  }

  /**
   * The run ends with its debris down (Spec 16 v1.21): pieces that never came to rest but lie where they are, each
   * since a time (s), have landed there. So has any the scan missed, laid to rest between two of its looks.
   */
  lieStill(lying: readonly { piece: Piece; since: number }[]): void {
    const land = (p: Piece, t: number) => {
      const e = p.light ? undefined : this.pieces.get(p.id);
      if (!e || e.fate !== "flying") return;
      e.fate = p.hidden ? "removed" : "landed";
      e.end(p.pos.x, p.pos.z, t);
    };
    for (const { piece, since } of lying) land(piece, since);
    const { time } = this.sim.snapshot;
    for (const p of [...this.sim.debris.settled, ...this.sim.debris.pieces.filter((q) => q.resting)]) land(p, Math.min(p.restedAt, time));
  }

  /** A snapshot of the record, safe mid-run (plain data: JSON round-trips it). */
  record(): StormRecord {
    const sim = this.sim;
    const snap = sim.snapshot;
    const tiles: SwathTile[] = [...this.tileOrder]
      .map((k) => ({ k, ti: Math.floor(k / 65536) - 32768, tj: (k % 65536) - 32768 }))
      .sort((a, b) => a.tj - b.tj || a.ti - b.ti)
      .map(({ k, ti, tj }) => ({ ti, tj, peak: Array.from(this.tiles.get(k)!, (v) => v) }));
    // The record lists homes first, then typed buildings, whichever joined first: hits by the record's order.
    const order: number[] = [];
    const buildings: BuildingRecord[] = sim.world.buildings.map((b, n) => {
      const i = this.homeAt[n] ?? this.sites.length;
      order.push(this.entry[i] ?? -1);
      const failures: FailureEntry[] = failuresOf(b).map((f) => ({
        time: f.time,
        part: f.part,
        index: f.index,
        load: f.load,
        capacity: f.capacity,
        mph: f.mph,
        cause: f.cause === "debris" ? "debris" : f.part === "roofBay" && f.sign === -1 ? "collapse" : "wind",
        ...(f.missile ? { missile: { ...f.missile } } : {}),
      }));
      for (const f of this.detailFails[n] ?? []) failures.push({ ...f });
      failures.sort((a, c) => a.time - c.time);
      const edge = sim.world.closestEdge(b);
      return {
        index: n,
        id: b.id,
        x: b.x,
        z: b.z,
        cls: b.cls,
        peak10: this.peak10[i] ?? 0,
        peakRoof: b.peakMph * MS_PER_MPH,
        ...(Number.isNaN(this.share[i] ?? NaN) ? {} : { stormShare: this.share[i]! }),
        closestEdge: Number.isFinite(edge) ? edge : null,
        dod: b.dod,
        dodHistory: (this.dodHistory[i] ?? []).map(([t, d]) => [t, d] as [number, number]),
        firstFail: failures.length ? failures[0]!.time : null,
        lastFail: failures.length ? failures[failures.length - 1]!.time : null,
        failures,
      };
    });
    sim.world.blocks.forEach((b, j) => {
      // One entry per building, with all its blocks' losses (Spec 22 v1.7).
      if (!isLead(b)) return;
      const i = this.blockAt[j] ?? this.sites.length;
      order.push(this.entry[i] ?? -1);
      const all = b.members ?? [b];
      // Its blocks follow each other; the one with the strongest wind tells the building's.
      const k = all.reduce((m, _, n) => (this.peak10[i + n]! > this.peak10[i + m]! ? n : m), 0);
      const edge = sim.world.closestEdge(b);
      const failures: FailureEntry[] = buildingLosses(b).map(({ type, loss: g, total }) => ({
        time: g.time,
        part: g.part,
        index: -1,
        load: g.load,
        capacity: g.capacity,
        mph: g.mph,
        cause: g.windTime < Infinity ? "wind" : g.byDebris ? "debris" : "collapse",
        count: g.count,
        total,
        ...(type !== b.type ? { partOf: type } : {}),
        ...(g.missile ? { missile: { ...g.missile } } : {}),
      }));
      buildings.push({
        index: buildings.length,
        id: b.id,
        type: b.type,
        di: b.di,
        x: b.x,
        z: b.z,
        cls: b.cls,
        peak10: this.peak10[i + k] ?? 0,
        peakRoof: Math.max(...all.map((m) => m.peakMph)) * MS_PER_MPH,
        ...(Number.isNaN(this.share[i + k] ?? NaN) ? {} : { stormShare: this.share[i + k]! }),
        closestEdge: Number.isFinite(edge) ? edge : null,
        dod: b.dod,
        dodHistory: (this.dodHistory[i] ?? []).map(([t, d]) => [t, d] as [number, number]),
        firstFail: failures.length ? failures[0]!.time : null,
        lastFail: failures.length ? failures[failures.length - 1]!.time : null,
        failures,
      });
    });
    const pieces = this.pieces.entries();
    const params = { ...sim.params } as TornadoParams;
    return {
      meta: {
        seed: sim.seed,
        preset: this.opts.preset ?? null,
        params,
        terrain: isField(snap.terrain) ? "auto (from the town)" : String(snap.terrain),
        dt: sim.dt,
        simTime: snap.time,
        appVersion: this.opts.appVersion ?? "dev",
        specs: { ...(this.opts.specs ?? {}) },
        ...(snap.storm ? { stormSteered: true } : {}),
      },
      townCenter: { ...(this.opts.townCenter ?? (isGenerated(sim.town) ? wholeTown(sim.town).middle : { x: 0, z: 0 })) },
      track: this.track.map((t) => ({ ...t })),
      swath: { cell: REPORT.cell, tile: REPORT.tile, tiles },
      buildings,
      ...(sim.world.tiles.length ? { near: true as const } : {}),
      ...streetRecord(sim.world),
      debris: {
        pieces,
        impacts: { ...copyImpacts(this.impacts), byHouse: order.map((e) => this.impacts.byHouse[e] ?? 0), firstAt: order.map((e) => this.impacts.firstAt[e] ?? null) },
        massSpawned: sim.debris.massSpawned,
        massLofted: sim.debris.massLofted,
        ledger: { aloft: sim.debris.massAloft, returned: sim.debris.massReturned, offMap: sim.debris.massOffMapAloft, untracked: sim.debris.massUntracked },
        light: this.lightRecord(),
      },
    };
  }
}

/** What failed of a house. (A generated town's home is opened only if something did, and closed again.) */
function failuresOf(b: Building): ReturnType<typeof allFailures> {
  if (!(b instanceof TownHome)) return allFailures(b);
  if (b.untouched) return [];
  const was = b.open;
  const all = allFailures(b);
  if (!was) b.close();
  return all;
}

function streetRecord(w: Pick<World, "poles" | "vehicles">): { street?: StreetRecord } {
  if (!w.poles || !w.vehicles) return {};
  const total: Record<string, number> = {};
  for (const v of w.vehicles.specs) total[v.kind] = (total[v.kind] ?? 0) + 1;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return {
    street: {
      poles: {
        total: w.poles.specs.length,
        damaged: w.poles.states.flatMap((s, i) => (s.dod < 1 ? [] : [{ id: i, x: w.poles!.specs[i]!.x, z: w.poles!.specs[i]!.z, dod: s.dod, by: s.by, t: s.dod >= 4 ? r2(s.brokenAt) : null, mph: r2(s.dod >= 4 ? s.mph : s.peak) }])),
      },
      vehicles: {
        total,
        moved: w.vehicles.states.flatMap((s, i) => {
          const v = w.vehicles!.specs[i]!;
          return s.time === Infinity ? [] : [{ id: i, kind: v.kind, x: r2(v.x), z: r2(v.z), fate: vehicleFate(s), moved: r2(s.moved), rise: r2(s.rise), t: r2(s.time), mph: r2(s.mph) }];
        }),
      },
    },
  };
}

const SURFACES: readonly SurfaceKind[] = ["pane", "garage", "wall", "gable", "roof"];

function emptyImpacts(n: number): ImpactRecord {
  const bySurface = {} as Record<SurfaceKind, ImpactTally>;
  for (const k of SURFACES) bySurface[k] = { hits: 0, broke: 0, perforated: 0, sidingTorn: 0, coverTorn: 0 };
  return { bySurface, byHouse: new Array<number>(n).fill(0), firstAt: new Array<number | null>(n).fill(null) };
}

function copyImpacts(I: ImpactRecord): ImpactRecord {
  const bySurface = {} as Record<SurfaceKind, ImpactTally>;
  for (const k of SURFACES) bySurface[k] = { ...I.bySurface[k] };
  return { bySurface, byHouse: [...I.byHouse], firstAt: [...I.firstAt] };
}

/** Compass bearing (deg, 0 = north, clockwise) of a ground-plane vector. North is −Z, east +X. */
export function compassOf(x: number, z: number): number {
  const a = (Math.atan2(x, -z) * 180) / Math.PI;
  return (a + 360) % 360;
}
