import { handleAgentTool } from "@/lib/agent/http";

/** Serves the Route response for the start agent request. */
export function POST(request: Request) {
  return handleAgentTool("start", request);
}
