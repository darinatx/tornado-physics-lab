/** Farmsteads (Spec 24, Slice D; Spec 25): lengths in m. "Look": chosen for how it looks, no source. */

export const FARMS = {
  /** Share of the quarter sections of open country on a country road that have one: a farm for every 2.6 km² (Spec 24: 1.9 to 3.3, by the farms' mean size in Oklahoma and Kansas). */
  share: 0.25,
  /** The widest its land may be along the road, and how far that keeps from the end of its piece of land. */
  wide: 112,
  apart: 6,
  /** Old farmhouses: how many have two stories (look). */
  twoStory: 0.6,
  /** From the front line to the house. */
  setback: [18, 32],
  /** Half the width of the lane (16 ft), and the lawn between it and the house: beside the garage's end, or before the garage door. */
  lane: 2.44,
  beside: [2.5, 5],
  before: [10, 14],
  /** The yard: from the house's back to it, its depth, and how far it reaches from the lane toward the house's side and to the other. */
  behind: [8, 14],
  deep: [25, 32],
  near: [8, 15],
  far: [12, 18],
  /** From the yard's edge to a building at it. */
  edge: 0.6,
  /** How many have a second barn, and how many of the first are old barns rather than machine sheds (look). */
  second: 0.65,
  old: 0.6,
  /** An old barn: along its ridge, across, walls, the roof's rise. At most the 232 m² (2,500 sq ft) of the EF scale's first damage indicator. */
  barn: { long: [13, 18], across: [9.5, 12.5], wall: [4, 4.5], pitch: 0.75, door: [3.6, 3.7] },
  /** A post-frame machine shed: the same; a low roof (3 or 4 in 12), a wide door. */
  machine: { long: [15, 19], across: [10, 12.2], wall: [3.7, 4.5], pitch: 0.3, door: [6, 3.5] },
  /** Steel bins: how many, across (307 of 717 in Iowa were up to 25 ft, 330 between 25 and 50: Troulis et al. 2022), rings of 44 in to a wall, the roof's slope (30°), and the gap between two. */
  bins: { count: [0, 5], small: [4.6, 7.6], large: [7.6, 11], share: 0.5, ring: 1.12, rings: [4, 8], slope: 0.577, gap: 1.2 },
  /** The windbreak on the north and west sides: rows, from what stands there to the first, between two rows, and along one (Spec 15). */
  belt: { rows: 2, clear: 10, between: 6, along: 6.5, missing: 0.12 },
  /** Trees on the lawn round the house: how many are tried, and how far apart they stand. */
  yardTrees: 9,
  treesApart: 8,
  /** The share of places for a car at the house and in the yard that are taken. */
  taken: 0.75,
  /** Colors (look): red, white and gray barns; the sheds' sheet; galvanized steel. */
  colors: { barn: [0x8e2f24, 0x8e2f24, 0xe6e2d6, 0x8b857b], barnRoof: [0x6f7174, 0x4d4f52, 0x7b5a45], machine: [0xc9cdcb, 0xb9c4b4, 0xd8d2bd, 0x9fb0ba], machineRoof: [0xaab0b2, 0x8a9296, 0x5f7466], trim: 0xe9e6dc, bin: 0xc3c8ca, binRoof: 0xb2b8bb, silo: [0xbdb9ae, 0xc8c3b4, 0xaeaba2], siloCap: [0xc9cdcf, 0x9a4a3c, 0xb7bcbe], corn: 0xc99a45, silage: 0x6f6a3c },
} as const;

/** The most a farmstead's middle may lie from the middle of its piece of land (`c` m a side), along the road (m). */
export const farmRoom = (c: number): number => Math.max(0, c / 2 - FARMS.wide / 2 - FARMS.apart - 9.15);
