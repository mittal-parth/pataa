import { expect, test } from "vitest";
import { locateDriver } from "@/lib/agent/locate";
import { walkFixture } from "@/lib/store/fixture";
import cases from "./locate-cases.json";

test("locates Drivers on the sample Route across all four language groups", async () => {
  const route = walkFixture.routes[0];
  const results = [];
  for (let index = 0; index < cases.length; index += 4) {
    const batch = cases.slice(index, index + 4);
    results.push(...await Promise.all(batch.map(async (sample) => {
      const start = performance.now();
      try {
        const match = await locateDriver(route, sample.description);
        const waypoint = route.waypoints.find(({ position }) => position === match.position);
        return { ...sample, matched: match.confidence !== "low" && waypoint?.id === sample.expectedWaypointId,
          actual: match.position, confidence: match.confidence, ms: Math.round(performance.now() - start) };
      } catch (error) {
        const failure = error instanceof Error ? error.message.split("\n")[0] : "Unknown failure";
        return { ...sample, matched: false, actual: undefined, confidence: failure, ms: Math.round(performance.now() - start) };
      }
    })));
  }
  for (const group of ["overall", ...new Set(cases.map(({ language }) => language))]) {
    const rows = group === "overall" ? results : results.filter(({ language }) => group === language);
    const latency = rows.map(({ ms }) => ms).sort((a, b) => a - b);
    const correct = rows.filter(({ matched }) => matched).length;
    console.info(group, {
      correct, total: rows.length, p50Ms: latency[Math.ceil(latency.length * 0.5) - 1],
      p95Ms: latency[Math.ceil(latency.length * 0.95) - 1],
    });
  }
  console.info("Mismatches", results.filter(({ matched }) => !matched)
    .map(({ id, expectedPosition, actual, confidence }) => ({ id, expectedPosition, actual, confidence })));
  expect(results.filter(({ matched }) => matched).length / results.length).toBeGreaterThanOrEqual(0.85);
}, 180_000);
