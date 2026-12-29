/**
 * A home of a generated town (Spec 24, Slice C). Until someone asks for its parts it is only its name plate (where it stands, its size, its colors);
 * then they are made from its own random stream, the same in every thread. Once the storm has left it behind it is folded up again and keeps what
 * became of it: asked for once more, it is as it was.
 */
import type { Building, HouseSpec, QueuedImpact } from "../../core/damage/types";
import type { ConstructionClass } from "../../config/buildings";
import { createHouse, forgetCaps, keepCaps } from "../../core/damage/building";
import { faceNormal } from "../../core/damage/loads";
import type { Vec2 } from "../../core/math/vec";
import { applyFailures, countParts, newFailures } from "../../core/damage/parts";
import type { PartFailure } from "../../core/damage/parts";
import { rngFor } from "../../core/structure/features";
import { FOR, mix } from "./draws";

/** The stream a home of town number `town` is made from. */
export const homeStream = (town: number, id: number): (() => number) => rngFor(mix(town, FOR.house, id));

/** Looks after which an open home that nobody needs is closed again (each at most 0.5 s after the last). */
const REST_LOOKS = 8;

/** Its faces' outward normals; homes along a straight street share them. */
const NORMALS = new Map<number, Vec2[]>();
function normalsAt(yaw: number): Vec2[] {
  let n = NORMALS.get(yaw);
  if (!n) NORMALS.set(yaw, (n = [0, 1, 2, 3].map((k) => faceNormal(yaw, k))));
  return n;
}

/** What became of a home's parts: a folded home's memory. */
interface Kept {
  failed: PartFailure[];
  sidingLost: number[];
  coverLost: number[];
  holes: number[];
}

export class TownHome implements Building {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly width: number;
  readonly depth: number;
  readonly wallHeight: number;
  readonly roofRise: number;
  readonly roofHeight: number;
  readonly cls: ConstructionClass;
  readonly frontFace: number;
  readonly hasGarage: boolean;
  readonly wallColor: number;
  readonly roofColor: number;
  readonly lot: HouseSpec["lot"];
  readonly stories: HouseSpec["stories"];
  deficitIn = 0;
  peakMph = 0;
  dod = 0;
  shift: Building["shift"] = null;
  slide: Building["slide"] = null;
  moving: Building["moving"] = null;
  rev = 0;
  breached = false;
  minCap = 0;
  impacts: QueuedImpact[] = [];
  garageImpactPa = 0;
  standIn: Building | undefined = undefined;
  standInFor: number | undefined = undefined;
  detail: boolean | undefined = undefined;
  detailFailures: Building["detailFailures"] = undefined;
  private parts: Building | null = null;
  private kept: Kept | null = null;
  /** In the page's copy: something has happened to it, so it is drawn by itself. */
  altered = false;
  /** Looks in a row at which it was open and far from failing. */
  private calm = 0;

  constructor(
    private readonly spec: HouseSpec,
    private readonly town: number,
  ) {
    this.id = spec.id;
    this.x = spec.x;
    this.z = spec.z;
    this.yaw = spec.yaw;
    this.width = spec.width;
    this.depth = spec.depth;
    this.wallHeight = spec.wallHeight;
    this.roofRise = spec.roofRise;
    this.roofHeight = spec.wallHeight + spec.roofRise / 2;
    this.cls = spec.cls;
    this.frontFace = spec.frontFace;
    this.hasGarage = spec.hasGarage;
    this.wallColor = spec.wallColor;
    this.roofColor = spec.roofColor;
    this.lot = spec.lot;
    this.stories = spec.stories;
  }

  /** Its parts are there. */
  get open(): boolean {
    return this.parts !== null;
  }
  /** Nothing has ever been done to it: it is as its layout says. */
  get untouched(): boolean {
    return this.kept === null && this.rev === 0 && (this.parts === null || !lost(this.parts));
  }

  private make(): Building {
    const h = (this.parts = createHouse(this.spec, homeStream(this.town, this.id)));
    this.calm = 0;
    const { kept } = this;
    if (kept) {
      applyFailures(h, kept.failed);
      [h.sidingLost, h.coverLost, h.holes] = [kept.sidingLost, kept.coverLost, kept.holes];
      this.kept = null;
    }
    return h;
  }

  /** Its parts away, what became of them kept. */
  close(): void {
    const h = this.parts;
    if (!h) return;
    const failed = newFailures(h, new Uint8Array(countParts(h)));
    this.kept = failed.length || lost(h) ? { failed, sidingLost: h.sidingLost, coverLost: h.coverLost, holes: h.holes } : null;
    this.parts = null;
  }

  /** The storm has left it. */
  fold(): void {
    this.close();
    // (Both are worked out again from its parts.)
    this.minCap = 0;
    forgetCaps(this);
  }

  /** The page looked at it: its parts go a while after they were made. */
  idle(): void {
    if (this.parts && ++this.calm > REST_LOOKS) this.fold();
  }

  /** Ahead of the storm: what the calm screens need, worked out from its parts, which are put away again. */
  ready(): this {
    if (this.minCap === 0) {
      keepCaps(this);
      this.close();
    }
    return this;
  }

  /** It was looked at and is far from failing: its parts can go, at once if the look itself asked for them (`was` it open before?), else once
   *  nobody has needed them for a few looks. */
  rest(was: boolean): void {
    if (this.parts && !this.breached && (!was || ++this.calm > REST_LOOKS)) this.close();
  }

  get nx() { return (this.parts ?? this.make()).nx; }
  get ne() { return (this.parts ?? this.make()).ne; }
  get panels() { return (this.parts ?? this.make()).panels; }
  get panes() { return (this.parts ?? this.make()).panes; }
  get garage() { return (this.parts ?? this.make()).garage; }
  get siding() { return (this.parts ?? this.make()).siding; }
  get sections() { return (this.parts ?? this.make()).sections; }
  get bays() { return (this.parts ?? this.make()).bays; }
  get bayWalls() { return (this.parts ?? this.make()).bayWalls; }
  get cornerPartner() { return (this.parts ?? this.make()).cornerPartner; }
  get floor() { return this.stories === 2 ? (this.parts ?? this.make()).floor : undefined; }
  get partitions() { return (this.parts ?? this.make()).partitions; }
  get coreRoom() { return (this.parts ?? this.make()).coreRoom; }
  get anchorage() { return (this.parts ?? this.make()).anchorage; }
  get sweep() { return (this.parts ?? this.make()).sweep; }
  get normals() { return normalsAt(this.yaw); }
  get extras() { return (this.parts ?? this.make()).extras; }
  get impactPa() { return (this.parts ?? this.make()).impactPa; }
  get impactBy() { return (this.parts ?? this.make()).impactBy; }
  // (A frame's message hands these over whole.)
  get sidingLost() { return (this.parts ?? this.make()).sidingLost; }
  set sidingLost(v: number[]) { (this.parts ?? this.make()).sidingLost = v; }
  get coverLost() { return (this.parts ?? this.make()).coverLost; }
  set coverLost(v: number[]) { (this.parts ?? this.make()).coverLost = v; }
  get holes() { return (this.parts ?? this.make()).holes; }
  set holes(v: number[]) { (this.parts ?? this.make()).holes = v; }
}

const lost = (h: Building): boolean => h.sidingLost.some((v) => v > 0) || h.coverLost.some((v) => v > 0) || h.holes.some((v) => v > 0);
/** Is this one of a generated town's homes that nothing has happened to? */
export const isUntouched = (b: Building): boolean => b instanceof TownHome && b.untouched;
