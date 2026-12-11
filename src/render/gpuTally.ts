/**
 * GPU memory tally (Spec 21 v1.3, MOB-17): bytes of the textures and renderbuffers allocated
 * on a WebGL2 context, counted at the calls that allocate them (texStorage*, texImage*,
 * renderbufferStorage*), so everything three.js makes is counted, its own targets included.
 * Vertex buffers aren't counted (the spec's budget is textures and render targets).
 */

/** Bytes per texel for the sized internal formats three.js uses; unknown ones count 4. */
const BPP: Record<number, number> = {
  0x8229: 1, // R8
  0x822b: 2, // RG8
  0x8051: 3, // RGB8
  0x8058: 4, // RGBA8
  0x8c43: 4, // SRGB8_ALPHA8
  0x822d: 2, // R16F
  0x822f: 4, // RG16F
  0x881b: 6, // RGB16F
  0x881a: 8, // RGBA16F
  0x822e: 4, // R32F
  0x8230: 8, // RG32F
  0x8815: 12, // RGB32F
  0x8814: 16, // RGBA32F
  0x8c3a: 4, // R11F_G11F_B10F
  0x8d62: 2, // RGB565
  0x81a5: 2, // DEPTH_COMPONENT16
  0x81a6: 4, // DEPTH_COMPONENT24
  0x8cac: 4, // DEPTH_COMPONENT32F
  0x88f0: 4, // DEPTH24_STENCIL8
  0x8cad: 8, // DEPTH32F_STENCIL8
  0x8d48: 1, // STENCIL_INDEX8
  0x1908: 4, // RGBA (unsized, with UNSIGNED_BYTE)
  0x1907: 3, // RGB
  0x1909: 1, // LUMINANCE
  0x1906: 1, // ALPHA
};
const bpp = (f: number) => BPP[f] ?? 4;

export interface GpuTally {
  /** Bytes allocated now. */
  bytes(): number;
  /** Forget everything: a lost context's memory is gone (MOB-13). */
  reset(): void;
}

type Obj = object;

export function installGpuTally(gl: WebGL2RenderingContext): GpuTally {
  /** Per texture: bytes per (face, level) key. */
  const tex = new Map<Obj, Map<string, number>>();
  const rb = new Map<Obj, number>();
  let total = 0;
  let unit = 0;
  const bound = new Map<string, Obj | null>(); // `${unit}:${target}` → texture
  let boundRb: Obj | null = null;
  const CUBE_FACE0 = gl.TEXTURE_CUBE_MAP_POSITIVE_X;

  const texTarget = (target: number) => (target >= CUBE_FACE0 && target < CUBE_FACE0 + 6 ? gl.TEXTURE_CUBE_MAP : target);
  const setLevel = (target: number, level: number, bytes: number) => {
    const t = bound.get(`${unit}:${texTarget(target)}`);
    if (!t) return;
    let m = tex.get(t);
    if (!m) tex.set(t, (m = new Map()));
    const key = `${target}:${level}`;
    total += bytes - (m.get(key) ?? 0);
    m.set(key, bytes);
  };
  const wrap = <K extends keyof WebGL2RenderingContext>(name: K, after: (...a: never[]) => void) => {
    const orig = (gl[name] as unknown as (...a: unknown[]) => unknown).bind(gl);
    (gl as unknown as Record<string, unknown>)[name] = (...a: unknown[]) => {
      const r = orig(...a);
      (after as (...a: unknown[]) => void)(...a);
      return r;
    };
  };

  wrap("activeTexture", (u: number) => {
    unit = u - gl.TEXTURE0;
  });
  wrap("bindTexture", (target: number, t: Obj | null) => {
    bound.set(`${unit}:${target}`, t);
  });
  wrap("deleteTexture", (t: Obj | null) => {
    const m = t && tex.get(t);
    if (!m) return;
    for (const b of m.values()) total -= b;
    tex.delete(t);
  });
  wrap("texStorage2D", (target: number, levels: number, f: number, w: number, h: number) => {
    const faces = target === gl.TEXTURE_CUBE_MAP ? 6 : 1;
    for (let l = 0; l < levels; l++) setLevel(target, l, faces * bpp(f) * Math.max(1, w >> l) * Math.max(1, h >> l));
  });
  wrap("texStorage3D", (target: number, levels: number, f: number, w: number, h: number, d: number) => {
    const is3D = target === gl.TEXTURE_3D;
    for (let l = 0; l < levels; l++) setLevel(target, l, bpp(f) * Math.max(1, w >> l) * Math.max(1, h >> l) * (is3D ? Math.max(1, d >> l) : d));
  });
  wrap("texImage2D", (...a: unknown[]) => {
    const [target, level, f] = a as number[];
    // (target, level, internalformat, width, height, border, format, type, …) or
    // (target, level, internalformat, format, type, source)
    let w: number, h: number;
    if (a.length >= 8 && typeof a[3] === "number" && typeof a[4] === "number" && typeof a[5] === "number") [w, h] = [a[3] as number, a[4] as number];
    else {
      const src = a[5] as { width?: number; height?: number; videoWidth?: number; videoHeight?: number } | null;
      w = src?.videoWidth ?? src?.width ?? 0;
      h = src?.videoHeight ?? src?.height ?? 0;
    }
    setLevel(target!, level!, bpp(f!) * w * h);
  });
  wrap("texImage3D", (target: number, level: number, f: number, w: number, h: number, d: number) => {
    setLevel(target, level, bpp(f) * w * h * d);
  });
  wrap("bindRenderbuffer", (_target: number, r: Obj | null) => {
    boundRb = r;
  });
  const setRb = (bytes: number) => {
    if (!boundRb) return;
    total += bytes - (rb.get(boundRb) ?? 0);
    rb.set(boundRb, bytes);
  };
  wrap("renderbufferStorage", (_t: number, f: number, w: number, h: number) => setRb(bpp(f) * w * h));
  wrap("renderbufferStorageMultisample", (_t: number, samples: number, f: number, w: number, h: number) => setRb(Math.max(1, samples) * bpp(f) * w * h));
  wrap("deleteRenderbuffer", (r: Obj | null) => {
    if (!r || !rb.has(r)) return;
    total -= rb.get(r)!;
    rb.delete(r);
  });

  return {
    bytes: () => total,
    reset() {
      tex.clear();
      rb.clear();
      bound.clear();
      boundRb = null;
      total = 0;
    },
  };
}
