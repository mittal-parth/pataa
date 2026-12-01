/** Exercises the repository prompt against a live model and in-process Pataa tools. */
import { readFile } from "node:fs/promises";
import { generateText, stepCountIs, tool, type ModelMessage } from "ai";
import { expect, test, vi } from "vitest";
import { z } from "zod";
import config from "../agent/config.json";
import { handleAgentTool } from "@/lib/agent/http";
import { tokenFactoryModel } from "@/lib/agent/models";
import { demoCallId, fixtureStore, walkFixture } from "@/lib/store/fixture";
import type { AgentResponses } from "@/lib/types";

test("waits for confirmation and relocates a Driver who skipped a Waypoint", async () => {
  vi.stubEnv("SARVAM_TOOL_SECRET", "local-guidance-eval");
  try {
    const template = await readFile(new URL("../agent/prompt.md", import.meta.url), "utf8");
    const place = walkFixture.places[0];
    const route = walkFixture.routes[0];
    const variables = new Map([
      ["call_id", demoCallId],
      ["place_name", place.name],
      ["delivery_notes", place.deliveryNotes],
      ["route_summary", route.waypoints.map(({ label }) => label).join(" → ")],
    ]);
    const system = template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => variables.get(name) ?? "");
    const directionTemplate = config.tools.find(({ name }) => name === "get_directions")!.resp_template!;
    const messages: ModelMessage[] = [
      { role: "assistant", content: "Are you the driver making the delivery?" },
      { role: "user", content: "Yes, I’m the delivery driver." },
      { role: "assistant", content: "What landmark can you see nearby?" },
    ];
    const issuedPositions: number[] = [];
    const toolSequence: string[] = [];
    let directionPosition = "start";
    const tools = {
      locate_driver: tool({
        description: "Find the Driver's Waypoint from the latest description.",
        inputSchema: z.object({ description: z.string() }),
        execute: async ({ description }) => {
          const position = /fourth.floor|landing/i.test(description) ? 6 : 3;
          directionPosition = "start";
          toolSequence.push(`locate:${position}`);
          return { location_state: "confirmed", position, label: route.waypoints[position].label, confidence: "high" };
        },
      }),
      get_directions: tool({
        description: "Give or repeat the current instruction, or advance one position after the Driver confirms completion.",
        inputSchema: z.object({
          from_position: z.number().int().optional().describe("Starting position from locate_driver, for the first instruction only."),
          progress_confirmed: z.boolean().describe("True only if the Driver's latest reply explicitly says the current instruction is completed."),
        }),
        execute: async (input) => {
          const response = await handleAgentTool("get_directions", new Request("http://localhost/api/agent/directions", {
            method: "POST",
            headers: { authorization: "Bearer local-guidance-eval", "content-type": "application/json" },
            body: JSON.stringify({
              call_id: demoCallId,
              location_state: "confirmed",
              direction_position: directionPosition,
              ...input,
            }),
          }), fixtureStore);
          if (!response.ok) return { error: "Wait for the Driver to confirm completion." };
          const result: AgentResponses["get_directions"] = await response.json();
          directionPosition = result.direction_position;
          issuedPositions.push(result.steps[0].position);
          toolSequence.push(`directions:${result.steps[0].position}`);
          return directionTemplate.replace(/\{\{(spoken|next_position)\}\}/g,
            (_, name: "spoken" | "next_position") => String(result[name] ?? "none"));
        },
      }),
    };
    const model = tokenFactoryModel("sarvam-105b-conversations");

    /** Runs one Driver reply and keeps the real model's tool messages for the next turn. */
    const reply = async (content: string) => {
      messages.push({ role: "user", content });
      const result = await generateText({
        model, system, tools, messages, stopWhen: stepCountIs(4), temperature: 0,
        abortSignal: AbortSignal.timeout(25_000), maxRetries: 0,
      });
      messages.push(...result.response.messages);
      return result.text;
    };

    const first = await reply("I’m at Diamond District Gate 2 next to the security booth.");
    expect(issuedPositions).toEqual([3]);
    expect(first).toMatch(/security/i);
    expect(first).not.toMatch(/reception|lift|elevator/i);

    const acknowledgment = await reply("Okay, I’ll do that.");
    expect(issuedPositions.every((position) => position === 3)).toBe(true);
    expect(acknowledgment).not.toMatch(/reception|lift|elevator/i);

    const advance = await reply("I’ve checked in with security and they told me to go inside. I finished that step.");
    expect(issuedPositions.filter((position) => position !== 3)).toEqual([4]);
    expect(advance).toMatch(/reception/i);
    expect(advance).not.toMatch(/lift|elevator/i);

    const beforeRelocation = toolSequence.length;
    await reply("I skipped reception. I’m already standing at the fourth-floor lift landing.");
    expect(toolSequence.slice(beforeRelocation)).toEqual(["locate:6", "directions:6"]);
  } finally {
    vi.unstubAllEnvs();
  }
}, 85_000);
