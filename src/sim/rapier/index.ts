/**
 * Rapier, without the garbage collector's bookkeeping (Spec 18 v1.6). Its wasm glue registers every vector it
 * hands out with a FinalizationRegistry, in case no one frees it; its own API frees each at once, so nothing is
 * left to finalize (over a town pass only the world's 13 parts stay, and `World.free` frees those). With tens of
 * thousands of vectors a second that took 5% of the heavy-debris step. The glue makes its registries as it
 * loads: for that moment they are ones that do nothing. The order of the imports matters.
 */
import "./quiet";
import RAPIER from "@dimforge/rapier3d-simd-compat";
import "./restore";

export default RAPIER;
