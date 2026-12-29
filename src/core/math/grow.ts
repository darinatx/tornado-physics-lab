type Numbers = Float64Array | Float32Array | Int32Array | Uint32Array | Uint8Array | Int8Array;

/** This array with room for `n` numbers: itself if it has it, else a longer copy (half as long again as needed, so that growing stays rare).
 *  New places hold `fill`. */
export function grown<T extends Numbers>(a: T, n: number, fill = 0): T {
  if (n <= a.length) return a;
  const out = new (a.constructor as new (length: number) => T)(Math.ceil(n * 1.5));
  out.set(a);
  if (fill !== 0) out.fill(fill, a.length);
  return out;
}
