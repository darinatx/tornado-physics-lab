/** Imported just after Rapier: see `index.ts`. */
import { kept } from "./quiet";

(globalThis as { FinalizationRegistry: unknown }).FinalizationRegistry = kept;
