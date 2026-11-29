import { handleAgentTool } from "@/lib/agent-stubs";

/** Serves the fixture response for the locate_driver agent request. */
export function POST(request: Request) {
  return handleAgentTool("locate_driver", request);
}
