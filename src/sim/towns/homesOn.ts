/** How many homes a town's land holds (Spec 24, step 5): apart from the plan, for the page. */
import { HOMES_PER_KM2, USE } from "../../config/towns";
import type { Age, Use } from "../../config/towns";

/** Homes a km² on land of a kind and age. */
export function homesOn(use: Use, age: Age): number {
  const H = HOMES_PER_KM2;
  return use === USE.homes ? H.homes[age] : use === USE.roomy ? H.roomy[age] : use === USE.flats ? H.flats : use === USE.mobile ? H.mobile : use === USE.main ? H.main : use === USE.downtown ? H.downtown : 0;
}
