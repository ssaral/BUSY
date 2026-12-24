import { defineConfig } from "vitest/config";

// The engine is pure, so test files cannot affect each other and may share one module cache.
export default defineConfig({ test: { isolate: false } });
