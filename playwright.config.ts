import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:3100";

export default defineConfig({
  testDir: "./e2e",
  use: { ...devices["Pixel 7"], baseURL },
  webServer: {
    command: "pnpm dev --hostname 127.0.0.1 --port 3100",
    url: baseURL,
    env: { SARVAM_TOOL_SECRET: "playwright-fixture-secret", SARVAM_MODEL_API_KEY: "" },
  },
});
