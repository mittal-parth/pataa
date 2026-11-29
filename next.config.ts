import type { NextConfig } from "next";

export default {
  agentRules: false,
  outputFileTracingIncludes: { "/api/dashboard/fixture/\\[filename\\]": ["./fixtures/walk-01/frames/*.jpg"] },
} satisfies NextConfig;
