import os from "node:os";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "scripts/**/*.test.mjs"],
    // child_process fork() often hits EPERM on Windows sandboxes; threads stay in-process.
    pool: "threads",
    maxWorkers: Math.max(1, Math.min(4, (os.cpus().length || 2) - 1))
  }
});
