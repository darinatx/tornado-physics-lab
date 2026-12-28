/**
 * Where a ray enters the cloud (Spec 11 v2.12, STORM-33). In clear air the march skips ahead, up to 0.8 km at a time
 * from far away, and lands at some depth in the cloud. Taking the cloud's color from there drew white dots all
 * over shaded cloud: sunlit at its edge, dark a little further in, and each ray landed somewhere else. So the last skip
 * is halved a few times to find the edge, and no step in cloud, the first included, takes much of it at once.
 */

/** Halvings of the skip: the edge to 1/16 of it. */
const HALVINGS = 4;
/** The most optical depth one step in cloud takes, and the shortest a step gets for it (km). */
const STEP_DEPTH = 0.6;
const STEP_MIN = 0.02;

/** The edge between `t - skip`, in clear air, and `t`, in cloud (km along the ray). */
export function cloudEdge(inCloud: (t: number) => boolean, t: number, skip: number): number {
  let a = t - skip;
  let b = t;
  for (let k = 0; k < HALVINGS; k++) {
    const m = 0.5 * (a + b);
    if (inCloud(m)) b = m;
    else a = m;
  }
  return b;
}

/** A step of `dt` km through cloud of extinction `sig` (1/km), held to STEP_DEPTH. */
export const cappedStep = (dt: number, sig: number): number => Math.min(dt, Math.max(STEP_DEPTH / sig, STEP_MIN));

/** The same in GLSL (needs `sampleDens`). */
export const EDGE_GLSL = /* glsl */ `
  float cloudEdge(vec3 ro, vec3 rd, float t, float skip) {
    float a = t - skip, b = t;
    for (int k = 0; k < ${HALVINGS}; k++) {
      float m = 0.5 * (a + b);
      vec2 d = sampleDens(ro + rd * m);
      if (max(d.r, 0.0) + d.g < 0.002) a = m; else b = m;
    }
    return b;
  }
  float cappedStep(float dt, float sig) { return min(dt, max(${STEP_DEPTH.toFixed(2)} / sig, ${STEP_MIN.toFixed(2)})); }
`;
