/**
 * Spec 04 v3.3: rain on paper and insulation. The storm's low-level echo as a rain rate (the
 * WSR-88D's Z–R relation), the rain's mass-weighted fall speed, and what a light piece collects.
 */
import { WET, type LightKind } from "../../config/debris";
import type { Vec3 } from "../math/vec";
import type { AloftStorm } from "../storm/aloft";
import { echoDbz } from "../storm/precip";
import { sampleEcho } from "../storm/surface";
import type { Piece } from "./piece";
import { terminalSpeed } from "./piece";

const CAP_Z = 10 ** (WET.zr.capDbz / 10);

/** Rain rate (mm/h) for the echo P: Z = 300·R^1.4 from Spec 20's dBZ, capped at 53 dBZ; 0 with
 *  no echo. */
export function rainRate(P: number): number {
  if (!(P > 0)) return 0;
  const z = Math.min(10 ** (echoDbz(P) / 10), CAP_Z);
  return Math.pow(z / WET.zr.a, 1 / WET.zr.b);
}

/** The rain's mass-weighted fall speed (m/s, sea level) at R mm/h: Marshall–Palmer drops with
 *  Atlas et al. (1973)'s fall speeds, V = a − b·(Λ/(Λ + c))⁴. */
export function rainFallSpeed(R: number): number {
  const L = WET.mp.lambda * Math.pow(R, WET.mp.exp);
  const q = L / (L + WET.atlas.c);
  return WET.atlas.a - WET.atlas.b * q * q * q * q;
}

/** Rain (mm/h) at a point: the echo grid's under it, below the melting level and outside R_max
 *  of the tornado's axis (cx, cz); 0 without the grid. */
export function rainAt(S: AloftStorm, pos: Vec3, cx: number, cz: number, rMax: number): number {
  const g = S.rain;
  if (!g || pos.y >= WET.meltingLevel) return 0;
  const tx = pos.x - cx;
  const tz = pos.z - cz;
  if (tx * tx + tz * tz < rMax * rMax) return 0;
  const dx = pos.x - S.mx;
  const dz = pos.z - S.mz;
  return rainRate(sampleEcho(g, (S.c * dx + S.s * dz) / 1000, (S.s * dx - S.c * dz) / 1000));
}

/** A tumbling piece's mean cross-section (m²): a quarter of its box's surface. */
export function catchArea(p: Piece): number {
  const [a, b, c] = p.def.dims as readonly [number, number, number];
  return (a * b + b * c + a * c) / 2;
}

/** A light piece's falling speed × this when wet: √(1 + W/m) (1 dry). */
export function wetFactor(p: Piece): number {
  return p.water ? Math.sqrt(1 + p.water / p.def.mass) : 1;
}

/** Water a light piece can hold (kg per real object). */
export function waterCapacity(p: Piece): number {
  return WET.capacity[p.kind as LightKind] * p.def.mass;
}

/** A light piece in rain R (mm/h) for dt (s): it gains ρ_w·R·(1 − v/V_r)⁺·S/4·dt (v its falling
 *  speed at sea level, wet), up to its capacity. */
export function collectRain(p: Piece, R: number, dt: number): void {
  if (!(R > 0)) return;
  const cap = waterCapacity(p);
  const w = p.water ?? 0;
  if (w >= cap) return;
  const v = terminalSpeed(p) * p.fall! * wetFactor(p);
  const rel = 1 - v / rainFallSpeed(R);
  if (!(rel > 0)) return;
  p.water = Math.min(cap, w + ((WET.rhoWater * R) / 3.6e6) * rel * catchArea(p) * dt);
}
