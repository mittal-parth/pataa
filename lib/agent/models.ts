/** Provides the named Token Factory models used by the agent pipeline. */
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

export const locateModelName = "glm5.3-flash";
export const visionModelName = "glm5.3-flash";

/** Builds an AI SDK model using the server-side Sarvam credential. */
export function tokenFactoryModel(model: string) {
  const apiKey = process.env.SARVAM_MODEL_API_KEY;
  if (!apiKey) throw new Error("SARVAM_MODEL_API_KEY is required");
  return createOpenAICompatible({
    name: "sarvam",
    apiKey,
    baseURL: "https://api.sarvam.ai/v2",
    supportsStructuredOutputs: true,
  }).chatModel(model);
}
