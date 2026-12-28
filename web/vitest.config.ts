import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  // Whole-catalog tests can run past the default 5 s limit on a CI runner.
  test: { include: ["src/**/*.test.ts"], testTimeout: 30_000 },
});
