import { handleSarvamCompletion } from "@/lib/agent/http";

/** Handles completion events for Phase 0 fixture calls. */
export function POST(request: Request) {
  return handleSarvamCompletion(request);
}
