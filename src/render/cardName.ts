/**
 * The graphics card's name, for the diagnostics and the frame test (Spec 21, MOB-18). Asking for it makes the page wait until the
 * card has caught up with everything it was given (10–40 ms), so it is asked once per graphics context (Spec 06, REND-39).
 */
export interface CardName {
  /** The name, or null when the browser doesn't give one (or the context is lost: then it is asked again). */
  get(): string | null;
  /** The context came back, maybe on another card. */
  forget(): void;
}

export function createCardName(gl: Pick<WebGL2RenderingContext, "getExtension" | "getParameter" | "RENDERER" | "isContextLost">): CardName {
  let known: { name: string | null } | null = null;
  return {
    get() {
      if (known) return known.name;
      if (gl.isContextLost()) return null;
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      const name: unknown = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
      known = { name: typeof name === "string" && name ? name : null };
      return known.name;
    },
    forget() {
      known = null;
    },
  };
}
