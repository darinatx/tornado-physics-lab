/**
 * Spec 20: the sim's lofted debris as the radar sees it (its debris signature). Every airborne
 * piece, as the real objects it stands for, binned on a 100 m grid round the tornado (storm frame,
 * km). Each adds its mean backscatter cross-section, tumbling: a quarter of its surface (2 faces,
 * so half a face) times its power reflectivity |R|² at 10.7 cm. |R| is the bulk dielectric value
 * (√ε-1)/(√ε+1), or less for a sheet much thinner than the wavelength, π t (ε-1)/λ; steel reflects
 * all of it. Weighted by where the piece sits in the beam's vertical pattern. Moved from the storm
 * POC (simStorm.ts) unchanged; the world → storm transform is passed in.
 */
import { DEBRIS_KINDS, WET, type LightKind } from "../../config/debris";
import { debrisBeamWeight, type DebrisEcho } from "./products";

/** Relative permittivity by debris kind (S band): vinyl siding and shingles ~3, glass ~6, wall
 *  chunks (masonry, drywall) ~4; garage doors are steel (reflect fully). Others: wood, OSB, framed
 *  panels, damp wood ~2.5. Representative values (Spec 20 Simplifications). */
// Insulation (Spec 20 v1.7): fiberglass at ~10 kg/m³ is ~0.4% glass by volume, ε ≈ 1 + 3·0.004
// (dilute mixing); paper is the default 2.5 as a 0.1 mm sheet.
const EPS: Record<string, number> = { siding: 3.0, shingle: 3.0, glass: 6.0, chunk: 4.0, garagePanel: Infinity, garageDoor: Infinity, insulation: 1.012 };
const EPS_DEFAULT = 2.5;
const WAVELENGTH_M = 0.107;

/** Power reflectivity |R|² of a piece of `kind`, `t` m thick. */
export function reflectivity(kind: string, t: number): number {
  const e = EPS[kind] ?? EPS_DEFAULT;
  if (!isFinite(e)) return 1;
  const r = Math.min((Math.sqrt(e) - 1) / (Math.sqrt(e) + 1), (Math.PI * t * (e - 1)) / WAVELENGTH_M);
  return r * r;
}

/** Spec 20 v1.8: water at S band, as |ε − 1| of 80 − 17i at ~10 °C (its loss part adds ~2% to
 *  |R|), and ice (ε 3.17 at 917 kg/m³), with the bulk reflectivity of liquid water (0.8) as the
 *  thin-layer rule's ceiling. */
const WATER = { eps: 81, rho: WET.rhoWater, bulk: 0.8 };
const ICE = { eps: 3.17, rho: 917 };

/**
 * Power reflectivity |R|² of a light piece of `kind` (dims m) holding `water` kg, at height y (m):
 * ice above the melting level, liquid below (Spec 20 v1.8). Paper: the sheet and its free water
 * (beyond what its fibres bind) as thin layers, π·Σ t(ε − 1)/λ; insulation: the water as randomly
 * oriented needles in the tuft (Polder–van Santen, dilute), then the bulk or thin-sheet rule. Dry,
 * or another kind: `reflectivity`.
 */
export function wetReflectivity(kind: string, dims: readonly number[], water: number, y: number): number {
  const t = dims[2]!;
  if (!(water > 0) || (kind !== "paper" && kind !== "insulation")) return reflectivity(kind, t);
  const w = y >= WET.meltingLevel ? ICE : WATER;
  const e0 = EPS[kind] ?? EPS_DEFAULT;
  if (kind === "paper") {
    const free = water - WET.bound[kind as LightKind] * DEBRIS_KINDS.paper.mass;
    if (!(free > 0)) return reflectivity(kind, t);
    const tw = free / (w.rho * dims[0]! * dims[1]!);
    const r = Math.min(WATER.bulk, (Math.PI * (t * (e0 - 1) + tw * (w.eps - 1))) / WAVELENGTH_M);
    return r * r;
  }
  const f = water / (w.rho * dims[0]! * dims[1]! * t);
  const e = e0 + (f / 3) * (w.eps - 1) * (1 + 4 / (w.eps + 1));
  const r = Math.min((Math.sqrt(e) - 1) / (Math.sqrt(e) + 1), (Math.PI * t * (e - 1)) / WAVELENGTH_M);
  return r * r;
}

/** What the radar needs of a debris piece (src/core/debris/piece.ts). */
export interface RadarPiece {
  pos: { x: number; y: number; z: number };
  resting: boolean;
  grounded?: boolean;
  hidden?: boolean;
  represents: number;
  kind: string;
  def?: { dims: readonly number[] };
  /** Rain it holds (kg per real object; paper and insulation, Spec 04 v3.3). */
  water?: number;
}

export const DEBRIS_GRID = { size: 12, n: 120 }; // km across, cells

/**
 * Bin the airborne pieces. `toStorm`: world (m) → storm frame (east, north km); `site`: the radar
 * (storm frame, km); `torPos`: the tornado (storm frame, km), the grid's centre. None airborne in
 * the beam: undefined.
 */
export function debrisEcho(
  pieces: Iterable<RadarPiece>,
  toStorm: (x: number, y: number, z: number) => [number, number],
  site: [number, number],
  torPos: [number, number],
  out?: DebrisEcho,
): DebrisEcho | undefined {
  const D = out ?? { grid: new Float32Array(DEBRIS_GRID.n * DEBRIS_GRID.n), x0: 0, y0: 0, size: DEBRIS_GRID.size, n: DEBRIS_GRID.n };
  D.grid.fill(0);
  D.x0 = torPos[0] - D.size / 2;
  D.y0 = torPos[1] - D.size / 2;
  const cell = D.size / D.n;
  let any = false;
  for (const pc of pieces) {
    if (pc.resting || pc.grounded || pc.hidden || pc.pos.y < 2) continue;
    const [ex, ny] = toStorm(pc.pos.x, pc.pos.y, pc.pos.z);
    const ci = Math.floor((ex - D.x0) / cell), cj = Math.floor((ny - D.y0) / cell);
    if (ci < 0 || cj < 0 || ci >= D.n || cj >= D.n) continue;
    const dims = pc.def?.dims ?? (DEBRIS_KINDS as Record<string, { dims: readonly number[] }>)[pc.kind]?.dims ?? [0.3, 0.3, 0.01];
    const R2 = pc.water ? wetReflectivity(pc.kind, dims, pc.water, pc.pos.y) : reflectivity(pc.kind, dims[2]!);
    const sigma = 0.5 * dims[0]! * dims[1]! * R2 * pc.represents;
    const w = debrisBeamWeight(pc.pos.y / 1000, Math.hypot(ex - site[0], ny - site[1]));
    if (w < 1e-4) continue;
    D.grid[cj * D.n + ci]! += sigma * w;
    any = true;
  }
  return any ? D : undefined;
}

/** Spec 20 v1.5 (RADAR-13): what the radar bins: the flying pieces, then the pieces aloft (Spec 04
 *  v3.0), by the same rule. */
export function* radarDebris<T>(pieces: Iterable<T>, aloft: Iterable<T>): Generator<T> {
  yield* pieces;
  yield* aloft;
}

