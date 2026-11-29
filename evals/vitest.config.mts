import base from "../vitest.config.mts";
import { defineConfig } from "vitest/config";

export default defineConfig({ ...base, test: { include: ["evals/*.test.ts"] } });
