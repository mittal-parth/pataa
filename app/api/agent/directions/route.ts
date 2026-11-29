import { handleAgentTool } from "@/lib/agent-stubs";

/** Serves the fixture response for the get_directions agent request. */
export function POST(request: Request) {
  return handleAgentTool("get_directions", request);
}
