/** The frame test (Spec 18 v1.13, BENCH-11): how evenly the app draws one fixed storm. */
export const FRAME_TEST = {
  /** The storm: this benchmark scene's town, seed, tornado, start point and window. */
  scene: "mixed-ef4",
  /** Drawing buffer (pixels), whatever the window's size: Spec 11's reference size. */
  size: { w: 1920, h: 1080 },
  /** A frame at most this long (ms) is on time: one 60 Hz frame (16.7) and the timer's jitter. */
  onTimeMs: 18,
  /** Frames this far apart (ms) or more, for this long (s) on end, with the thread idle: the browser holds the page back. Seen behind another window: 3.5 frames
   *  a second (286 ms), and none for minutes (Phase 14 slice F). */
  heldGapMs: 200,
  heldS: 1,
  /** Up to the last `settleS` before the window the storm runs at this speed (×), to save time: the same run, sooner. */
  warmSpeed: 4,
  /** Sim time (s) at the run's own speed, with the camera in place, before the window opens. */
  settleS: 3,
  /** `--passes`: the pass is off in every second block of this long (s); frames this soon (s) after a switch don't count. */
  blockS: 2,
  blockSkipS: 0.3,
  /** The Street camera (world m): 12 m over the middle of a north-south street 256 m beside the track, on its stronger-wind side,
   *  looking across it at the track. The core passes it 22 s into the run. */
  street: { position: { x: 200, y: 12, z: 165 }, target: { x: -21.7, y: 20, z: 37 } },
  /** The Above camera (v1.20): 100 m over the city, 3 km south of the town's middle, looking over it at the storm and on to the horizon. */
  above: { position: { x: 0, y: 100, z: 3000 }, target: { x: 0, y: 20, z: -1000 } },
  /** The Moves camera (v1.20): from Above's height every `everyS` (s) a quick turn by `turn` (degrees) in `turnS` (s), and every `jumpEvery`-th time a jump to another of these places (world m) instead. */
  moves: { everyS: 1, turnS: 0.25, turn: 120, jumpEvery: 3, places: [[0, 3000], [4200, -2600], [-5200, 700], [900, -6100]] },
} as const;
