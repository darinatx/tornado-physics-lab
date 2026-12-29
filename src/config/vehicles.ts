/**
 * Parked vehicles (Spec 23): sizes, masses, the wind on them, and where they stand. Every value has a
 * unit and a source; "estimate" and "look only" say where there is none.
 */

/** What is parked: four kinds of car, a school bus and a semi-trailer without its tractor. */
export type VehicleKind = "sedan" | "suv" | "pickup" | "van" | "bus" | "trailer";

export interface VehicleDef {
  label: string;
  /** kg, empty. */
  mass: number;
  /** Length, width, height (m). */
  length: number;
  width: number;
  height: number;
  /** Between a wheel's middle and the one across from it, and from axle to axle (m). */
  track: number;
  wheelbase: number;
  /** From its front bumper back to the front tires, and from the rear one forward to the rear tires (m): half of
   *  length less wheelbase, less the tire's radius (the bus and its wheels as drawn; a trailer is taken as a box). */
  overhang: readonly [front: number, rear: number];
  /** Height of the center of mass (m). */
  comY: number;
  /** Side seen by the wind: area (m²) and the height of its middle (m). */
  sideArea: number;
  sideY: number;
  /** Front seen by the wind (m²). */
  frontArea: number;
  /** Side force on the side's area at 90°; axial force on the front's at 0°. */
  side: number;
  axial: number;
  /** Lift on the plan's area: a + b·sin²β + c·sin²2β, β the wind's angle to the nose. */
  lift: readonly [number, number, number];
  /** Pitching: the load it takes off each wheel at the end the wind comes from, per Pa (m²), for wind near
   *  50° (the front) and near 140° (the rear). */
  pitch: readonly [front: number, rear: number];
  /** Height at which the wind on it is taken (m): the tests'. */
  windY: number;
}

const plain = { side: 1.5, axial: 0.9, lift: [0.1, 0.4, 0.1], pitch: [0, 0], windY: 1.5 } as const;

/**
 * Cars: the lift and pitching coefficients are set so that the first wheel lifts at the wind tunnel's speeds
 * (Schmidlin et al. 2002: a sedan at 52 m/s from 140° and 58–67 m/s from elsewhere; a minivan at 58 m/s from
 * 50° and 140° and 72–81 m/s from elsewhere), with ordinary side forces; center of mass from NHTSA's static
 * stability factors (track over twice its height: 1.4 for cars, 1.2 for SUVs, pickups and vans).
 * Bus and trailer: a bluff box; a 13,600 kg trailer then overturns at the 33 m/s Saiidi & Maragakis (1995) give.
 */
export const VEHICLES: Record<VehicleKind, VehicleDef> = {
  sedan: { label: "Sedan", mass: 1500, length: 4.8, width: 1.8, height: 1.45, track: 1.55, wheelbase: 2.75, overhang: [0.7, 0.7], comY: 0.55, sideArea: 5.2, sideY: 0.62, frontArea: 2.2, side: 1.15, axial: 0.35, lift: [0.1, 0.18, 0.2], pitch: [0, 0.706], windY: 1 },
  suv: { label: "SUV", mass: 2100, length: 5, width: 1.95, height: 1.8, track: 1.65, wheelbase: 2.85, overhang: [0.7, 0.7], comY: 0.69, sideArea: 7.2, sideY: 0.82, frontArea: 2.9, side: 0.75, axial: 0.4, lift: [0.05, 0.07, 0.1], pitch: [1.06, 1.25], windY: 1 },
  pickup: { label: "Pickup", mass: 2100, length: 5.6, width: 1.95, height: 1.85, track: 1.65, wheelbase: 3.5, overhang: [0.66, 0.66], comY: 0.69, sideArea: 7.2, sideY: 0.82, frontArea: 2.9, side: 0.71, axial: 0.45, lift: [0.05, 0.07, 0.1], pitch: [1.06, 1.25], windY: 1 },
  van: { label: "Minivan", mass: 2000, length: 5.1, width: 1.95, height: 1.75, track: 1.65, wheelbase: 3, overhang: [0.71, 0.71], comY: 0.67, sideArea: 7.2, sideY: 0.8, frontArea: 2.8, side: 0.72, axial: 0.35, lift: [0.05, 0.07, 0.1], pitch: [0.95, 1.13], windY: 1 },
  // Florida DOE: a 71-passenger Type C Blue Bird, 20,483 lb unladen, 476 in long.
  bus: { label: "School bus", mass: 9300, length: 12.1, width: 2.44, height: 3.1, track: 2, wheelbase: 7, overhang: [0.5, 3.6], comY: 1.15, sideArea: 32.7, sideY: 1.75, frontArea: 6.6, ...plain },
  // Hyundai Translead 53 ft dry van: 13,510 lb, 102.4 in wide, 13 ft 6 in high. On its landing legs in front.
  trailer: { label: "Semi-trailer", mass: 6130, length: 16.15, width: 2.6, height: 4.11, track: 2.2, wheelbase: 11, overhang: [0, 0], comY: 1.7, sideArea: 46.8, sideY: 2.65, frontArea: 7.6, ...plain },
};

/** Over its overhangs a vehicle begins this high (m; 16 in, where the bumper zone of 49 CFR 581 begins): what is
 *  lower there is air and soft skirt. */
export const BUMPER_LOW = 0.41;

/** How the wind takes hold, and when a vehicle counts as moved. */
export const VEHICLE_MOTION = {
  /** Tire sideways on pavement wet with the storm's rain (–; dry is about 0.7; estimate); along the vehicle only
   *  its locked axle holds: this share of its weight. */
  friction: 0.5,
  lockedShare: 0.6,
  /** How far vehicles differ in what holds them on pavement (COV, and its bounds as shares of the mean): wet
   *  pavement and tires from 0.35 to 0.7, and curb weights within a kind by some 13% (estimate). */
  gripCov: 0.2,
  gripRange: [0.6, 1.5],
  /** Sideways on a lawn (–): the tires dig in and plow a furrow, which is what trips most vehicles that roll
   *  (soil-trip tests: Cooperrider et al. 1998). Over a sedan's static stability factor, 1.4; estimate, checked by VEH-03. */
  soil: 1.5,
  /** Its body on the ground, over on its side or roof (–). */
  bodyFriction: 0.6,
  /** Width of the pitching peaks about 50° and 140° (°; the tests give the angles, the width is an estimate). */
  pitchWidth: 10,
  /** A field survey's "moved": over 1 m (Schmidlin et al. 2002). */
  movedM: 1,
  /** On its side or roof when its up axis is below this (cos 45°). */
  tippedUp: 0.707,
  /** Lofted: its middle this far above where it stood (m; estimate). */
  loftedM: 1.5,
  /** Its on-wheels lift and side force fade out between these up-axis values, and over this height of its
   *  underside (in vehicle heights): beyond, the wind presses on its faces as on any box (estimates). */
  upright: [0.6, 0.9],
  groundEffect: 1,
  /** Parked vehicles are looked at every this many debris steps, and each at least every `maxSkip` looks. */
  checkEvery: 4,
  maxSkip: 15,
  /** A parked vehicle's first slide is worked out at those looks alone, up to this far (m) and this fast (m/s):
   *  most gusts nudge one a few cm. From there on, or knocked that far or fast, it is a rigid body. */
  creepM: 0.1,
  creepSpeed: 1,
  /** One that is a body is parked again once it has stood still this long where it holds by itself (s): on its
   *  wheels, and over on its side or roof (longer: one balanced on its edge may still fall). */
  settleS: [0.04, 0.15],
  /** A parked one that was touched stands still below this (m/s and rad/s), at two looks running (1/15 s). */
  stillSpeed: 0.01,
  /** A parked vehicle within this of a moving body's way (m) is solid; then for this many debris steps more, by
   *  a body on its way and by one that sleeps. */
  nearM: 0.5,
  /** …unless its lowest point is over this (m): higher than a trailer. */
  highest: 4.5,
  keepSteps: [8, 20],
  /** It lies on something when its lowest point is this far over the ground or slab under it (m). */
  perchedM: 0.15,
  /** The heavy engine starts with the town's vehicles once the tornado's V_max reaches this (m/s). */
  engineFrom: 15,
} as const;

/** What a hit leaves on a vehicle (Spec 23 v1.2 §Dents): how it looks, not how it moves. */
export const VEHICLE_DAMAGE = {
  /** Under this closing speed nothing stays bent (m/s; 5 mph, the bumper standards' and CRASH3's no-damage speed). */
  least: 2.2,
  /** A side in by C (m) has taken A·C + B·C²/2 per meter of width (N/m, N/m²; NHTSA CRASH3, a compact car's front). */
  a: 55_600,
  b: 386_600,
  /** The roof holds `roofLoad` times the vehicle's weight when it is in by `roofAt` m (FMVSS 216a). */
  roofLoad: 3,
  roofAt: 0.127,
  /** Nothing presses on less of a side than this (m; estimate). */
  narrow: 0.3,
  /** The deepest dent: front and rear, left and right, roof (m; as far as the drawn shape can go). */
  most: [0.6, 0.6, 0.4, 0.4, 0.45],
  /** A window breaks once its side is in by this (m, each its own between the two), this much more for each share of the
   *  side's length between it and the hit; and once the roof is in by `roofGlass` times its own (estimates). */
  glass: [0.03, 0.12],
  /** The windshield and the rear window stand behind a hood and a trunk: this many times that (estimate). */
  ends: 3,
  away: 0.2,
  roofGlass: 1.2,
} as const;

/** Windows: a windshield, a rear window, and this many on each side. */
export const VEHICLE_WINDOWS: Record<VehicleKind, readonly [front: number, rear: number, side: number]> = { sedan: [1, 1, 2], suv: [1, 1, 3], pickup: [1, 1, 2], van: [1, 1, 3], bus: [1, 1, 11], trailer: [0, 0, 0] };

/** Where they are parked (Spec 23 §Placement): shares of places taken, estimates between published counts. */
export const VEHICLE_PLACES = {
  garage: 0.35,
  driveway: 0.55,
  curb: 0.45,
  /** Along a generated town's streets, where every home has a garage: as many per home as in the mixed town (0.45 of the 0.4 without one). */
  curbToo: 0.18,
  /** A shopper parks by the doors: this share at the building's end of the lot, this at the far one. */
  shops: [0.75, 0.15],
  downtown: 0.6,
  lots: 0.7,
  apartments: 0.4,
  yards: 0.35,
  church: 0.06,
  /** Along the mobile home park's lane, per home. */
  parkLane: 0.4,
  /** School buses at each school's curb; semi-trailers per warehouse door. */
  buses: { school: 4, highSchool: 6 },
  trailers: 0.4,
  /** Kinds of car (shares; estimate from what is sold, look only). */
  mix: { sedan: 0.4, suv: 0.33, pickup: 0.19, van: 0.08 },
  /** Backed into its stall; how far off its middle line (m) and how crooked (rad) it stands (look only). */
  backedIn: 0.15,
  off: 0.15,
  crooked: 0.02,
  /** A car's side from the curb face (m). */
  fromCurb: 0.25,
  /** Kept between a curbside car and a driveway, a walk or a corner (m). */
  curbClear: 1.5,
} as const;

/** Paint (look only; shares of cars by color as makers report them: mostly white, black, gray, silver). */
export const CAR_COLORS: readonly (readonly [color: number, share: number])[] = [
  [0xe8e8e6, 0.26],
  [0x1c1d20, 0.2],
  [0x5d6167, 0.18],
  [0xa9adb1, 0.14],
  [0x274a78, 0.08],
  [0x8c1f1f, 0.07],
  [0x6b5b45, 0.03],
  [0x2f4f3a, 0.02],
  [0xb5562a, 0.02],
];
export const BUS_COLOR = 0xe8a317;
export const TRAILER_COLOR = 0xdedfdd;
