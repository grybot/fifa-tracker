import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

// Integration tests touch a real Postgres DB and self-seed in beforeAll, so they
// run serially with generous timeouts, separate from the fast unit suite.
export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    environment: "node",
    include: ["tests/**/*.integration.test.ts"],
    exclude: ["node_modules", ".next"],
    fileParallelism: false,
    hookTimeout: 180_000,
    testTimeout: 60_000,
  },
});
