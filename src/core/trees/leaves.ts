/**
 * Leaf stripping (Spec 15 v1.8, TREE-15): a tree loses its leaves in eighths as its peak crown wind
 * passes the eighths' winds, U_L·exp(spread·Φ⁻¹((j − ½)/8)), so the share lost is
 * round(8·Φ(ln(U/U_L)/spread))/8. U_L is the tree's own median, from its seed. Pure.
 */
import { LEAVES } from "../../config/trees";
export { leafMedian } from "./tree";

/** Inverse standard normal CDF (Acklam's rational approximation, relative error < 1.2e-9). */
function probit(p: number): number {
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  }
  if (p > 1 - lo) return -probit(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q) / (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1);
}

/** exp(spread·Φ⁻¹((j − ½)/levels)) for j = 1..levels: the eighths' winds over the median. */
const STEPS: readonly number[] = Array.from({ length: LEAVES.levels }, (_, j) => Math.exp(LEAVES.spread * probit((j + 0.5) / LEAVES.levels)));

/** Wind (m/s) at which a tree that has lost `lost` steps loses the next (∞ when bare). */
export function nextLeafWind(t: { uLeaves: number }, lost: number): number {
  return lost >= LEAVES.levels ? Infinity : t.uLeaves * STEPS[lost]!;
}

/** Steps lost at peak crown wind u. */
export function leafStepsAt(t: { uLeaves: number }, u: number): number {
  let k = 0;
  while (k < LEAVES.levels && u >= t.uLeaves * STEPS[k]!) k++;
  return k;
}

/** Share of the leaves left at peak crown wind u. */
export function leavesLeftAt(t: { uLeaves: number }, u: number): number {
  return 1 - leafStepsAt(t, u) / LEAVES.levels;
}
