import { handleAgentTool } from "@/lib/agent/http";

/** Serves the Route response for the get_directions agent request. */
export function POST(request: Request) {
  return handleAgentTool("get_directions", request);
}
