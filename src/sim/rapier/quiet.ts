/** Imported just before Rapier: see `index.ts`. */
const host = globalThis as { FinalizationRegistry: unknown };
export const kept = host.FinalizationRegistry;
host.FinalizationRegistry = class {
  register(): void {}
  unregister(): boolean {
    return false;
  }
};
