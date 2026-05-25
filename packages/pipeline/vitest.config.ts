import { defineConfig } from "vitest/config";

export const config = defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    passWithNoTests: false,
  },
});

export { config as default };
