import { handleAgentTool } from "@/lib/agent-stubs";

/** Serves the fixture response for the start agent request. */
export function POST(request: Request) {
  return handleAgentTool("start", request);
}
