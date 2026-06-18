import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    environment: "node",
    include: ["lib/**/*.test.ts", "tests/**/*.test.ts"],
    // Integration tests (require a seeded+scored DB) run via vitest.integration.config.ts.
    exclude: ["node_modules", ".next", "**/*.integration.test.ts"],
    hookTimeout: 20000,
    testTimeout: 20000,
  },
});
