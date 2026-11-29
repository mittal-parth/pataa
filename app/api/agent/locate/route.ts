import { handleAgentTool } from "@/lib/agent/http";

/** Matches the Driver’s report to a Waypoint on their Route. */
export function POST(request: Request) {
  return handleAgentTool("locate_driver", request);
}
