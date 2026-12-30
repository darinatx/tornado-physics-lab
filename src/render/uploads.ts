/**
 * Only what changed goes to the graphics card (Spec 06 v1.43, REND-38). A layer writes its instances into its buffers and
 * adds the slots it wrote here; `mark` then has three.js send those runs of slots instead of the whole buffers.
 */
import { RedFormat } from "three";
import type { BufferAttribute, DataTexture, WebGLRenderer } from "three";

/** Runs of changed slots with at most this many unchanged ones between them are sent as one: a call costs more than 4 kB of matrices. */
const GAP = 64;

/** three.js clears a buffer's marks when it sends its parts, but not when it makes the buffer and sends all of it: do it then too. */
function clearMarks(this: BufferAttribute): void {
  this.clearUpdateRanges();
}

/** Mark `count` slots from `first` on to be sent at the next draw, with whatever is still waiting from before. */
export function markSlots(a: BufferAttribute, first: number, count: number): void {
  if (count <= 0) return;
  a.onUpload(clearMarks);
  const [from, to] = [first * a.itemSize, (first + count) * a.itemSize];
  // (The same slots marked again and again while the layer isn't drawn: still one mark.)
  const last = a.updateRanges[a.updateRanges.length - 1];
  if (last && from <= last.start + last.count && to >= last.start) {
    const end = Math.max(to, last.start + last.count);
    last.start = Math.min(from, last.start);
    last.count = end - last.start;
  } else a.addUpdateRange(from, to - from);
  a.needsUpdate = true;
}

/** The slots written since the last `mark`. */
export class ChangedSlots {
  private runs: [from: number, to: number][] = [];

  add(first: number, count = 1): void {
    const last = this.runs[this.runs.length - 1];
    if (last && first >= last[0] && first <= last[1] + GAP) last[1] = Math.max(last[1], first + count);
    else if (count > 0) this.runs.push([first, first + count]);
  }

  /** Have these buffers (one item a slot) send them, and start afresh. Returns the runs [from, to) sent. */
  mark(...buffers: readonly (BufferAttribute | null | undefined)[]): readonly (readonly [number, number])[] {
    if (!this.runs.length) return [];
    const runs = this.runs.sort((a, b) => a[0] - b[0]);
    this.runs = [];
    let k = 0;
    for (let i = 1; i < runs.length; i++) {
      if (runs[i]![0] <= runs[k]![1] + GAP) runs[k]![1] = Math.max(runs[k]![1], runs[i]![1]);
      else runs[++k] = runs[i]!;
    }
    for (const b of buffers) if (b) for (let i = 0; i <= k; i++) markSlots(b, runs[i]![0], runs[i]![1] - runs[i]![0]);
    runs.length = k + 1;
    return runs;
  }
}

/** Puts numbers (RGBA as floats; bytes: RGBA or one a texel, as the texture has them) in a rectangle of a texture on the graphics card, or of one of its smaller
 *  levels. The texture may have no data of its own here. */
export type SendTexels = (tex: DataTexture, x: number, y: number, w: number, h: number, data: Float32Array | Uint8Array, level?: number) => void;
export function texelSender(renderer: WebGLRenderer): SendTexels {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  return (tex, x, y, w, h, data, level = 0) => {
    renderer.initTexture(tex);
    const { __webglTexture } = renderer.properties.get(tex) as { __webglTexture?: WebGLTexture };
    if (!__webglTexture) return;
    renderer.state.bindTexture(gl.TEXTURE_2D, __webglTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, level, x, y, w, h, tex.format === RedFormat ? gl.RED : gl.RGBA, data instanceof Uint8Array ? gl.UNSIGNED_BYTE : gl.FLOAT, data);
    renderer.state.unbindTexture();
  };
}

/** Puts rows `from` to `to` (exclusive) of a texture's data on the graphics card. */
export type SendRows = (tex: DataTexture, from: number, to: number) => void;

/**
 * Rows of a texture of bytes (RGBA or one a texel), without the rest (REND-43). three.js r170 sends a texture whole; its `copyTextureToTexture`
 * could send a part, but asks for five settings first, and each answer waits until the graphics card has caught up.
 */
export function rowSender(renderer: WebGLRenderer): SendRows {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  return (tex, from, to) => {
    // (Makes it if it is new, or sends it whole if it is marked so.)
    renderer.initTexture(tex);
    const { __webglTexture } = renderer.properties.get(tex) as { __webglTexture?: WebGLTexture };
    if (!__webglTexture) return;
    const { data, width } = tex.image as { data: Uint8Array; width: number };
    const one = tex.format === RedFormat;
    renderer.state.bindTexture(gl.TEXTURE_2D, __webglTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, from, width, to - from, one ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, data, from * width * (one ? 1 : 4));
    renderer.state.unbindTexture();
  };
}
