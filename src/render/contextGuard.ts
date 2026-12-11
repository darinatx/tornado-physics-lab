/**
 * WebGL context loss (Spec 21, MOB-13). On loss it asks the browser to restore the context
 * (preventDefault), and drawing stops while the sim runs on; on restore the view's GPU-side
 * state is rebuilt once (three.js re-uploads its own resources; the caller restarts what only
 * lives in render targets, such as the storm's bakes) and drawing resumes with the current state.
 */
export class ContextGuard {
  lost = false;
  private pendingRebuild = false;

  constructor(
    canvas: EventTarget,
    private readonly hooks: { rebuild: () => void; onLost?: () => void; onRestored?: () => void },
  ) {
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.lost = true;
      hooks.onLost?.();
    });
    canvas.addEventListener("webglcontextrestored", () => {
      this.lost = false;
      this.pendingRebuild = true;
      hooks.onRestored?.();
    });
  }

  /** Call before drawing a frame: false while the context is lost. */
  beforeDraw(): boolean {
    if (this.lost) return false;
    if (this.pendingRebuild) {
      this.pendingRebuild = false;
      this.hooks.rebuild();
    }
    return true;
  }
}
