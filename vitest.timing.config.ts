import { configDefaults, defineConfig } from "vitest/config";
import app from "./vite.config";

/** The tests with a limit in ms or in speed (Spec 18, BENCH-13): one file at a time, nothing beside them. */
export default defineConfig({
  ...app,
  test: { ...app.test, include: ["tests/validation/*.timing.test.ts"], exclude: [...configDefaults.exclude], fileParallelism: false },
});
