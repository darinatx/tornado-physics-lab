/**
 * Spec 20 (RADAR-01): the radar site, fixed on the ground. It is put down once, at RADAR_SITE in the
 * storm frame (~50 km south-west of the storm), when the storm frame is first set; after that it
 * stays at that world point while the storm moves (and turns) past it, so its range and bearing
 * from the storm change. Moved from the storm POC (simStorm.ts) unchanged.
 */
import { RADAR_SITE } from "../core/storm/structure";

export class RadarSite {
  /** World position (m, x east, z south), once put down. */
  world: { x: number; z: number } | null = null;

  /** Put it down (once): `toWorld` maps the storm frame (east, north km) to world (x, z m). */
  place(toWorld: (e: number, n: number) => { x: number; z: number }): void {
    this.world ??= toWorld(RADAR_SITE[0], RADAR_SITE[1]);
  }

  /** Where it is now in the storm frame (km); `toStorm` maps world (x, z m) to it. */
  inStorm(toStorm: (x: number, z: number) => [number, number]): [number, number] {
    return this.world ? toStorm(this.world.x, this.world.z) : [RADAR_SITE[0], RADAR_SITE[1]];
  }
}
