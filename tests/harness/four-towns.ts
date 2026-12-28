/** A town of 4 times the area (Spec 08, SIM-19): the mixed town, and three more of it to the east, the south and between. */
import { createWorld, type World } from "../../src/sim/world";

export const fourTowns = (seed = 1): World => createWorld(seed, true, undefined, undefined, undefined, undefined, "four");
