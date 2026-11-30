/** Starts a phone Guidance call and ties its completion URL to its Pataa ID. */
import { createHmac } from "node:crypto";
import { z } from "zod";
import type { Store } from "@/lib/store";
import type { SarvamLanguage } from "@/lib/types";

const e164 = /^\+[1-9]\d{7,14}$/;
const responseSchema = z.object({ attempt_id: z.string().min(1) });
const rejectionDetail = z.union([z.string(), z.array(z.object({ msg: z.string() }))]);
const rejectionSchema = z.object({
  detail: rejectionDetail.optional(),
  message: z.string().optional(),
  error: z.union([z.string(), z.object({
    message: z.string().optional(),
    data: z.object({ details: rejectionDetail.optional() }).optional(),
  })]).optional(),
});
const startingCalls = new Set<string>();
export const languageNames: Record<SarvamLanguage, string> = {
  "as-IN": "Assamese", "bn-IN": "Bengali", "en-IN": "English", "gu-IN": "Gujarati",
  "hi-IN": "Hindi", "kn-IN": "Kannada", "ml-IN": "Malayalam", "mr-IN": "Marathi",
  "od-IN": "Odia", "pa-IN": "Punjabi", "ta-IN": "Tamil", "te-IN": "Telugu",
};

/** Creates a credential usable only for one call's instant outbound completion. */
export function completionToken(callId: string, secret: string) {
  return createHmac("sha256", secret).update("sarvam-completion:").update(callId).digest("hex");
}

/** Submits an existing phone call to Sarvam using the Place’s opening language. */
export async function placeCall(callId: string, driverPhone: string, store?: Store) {
  if (!e164.test(driverPhone)) throw new Error("Driver phone must be in E.164 format");
  const config = z.object({
    SARVAM_API_KEY: z.string().min(1),
    SARVAM_ORG_ID: z.string().min(1),
    SARVAM_WORKSPACE_ID: z.string().min(1),
    SARVAM_APP_ID: z.string().min(1),
    SARVAM_APP_VERSION: z.coerce.number().int().positive(),
    SARVAM_CONNECTION_ID: z.string().min(1),
    SARVAM_AGENT_PHONE: z.string().regex(e164),
    SARVAM_WEBHOOK_SECRET: z.string().min(32),
    SARVAM_CALLBACK_ORIGIN: z.url({ protocol: /^https$/ }),
  }).safeParse(process.env);
  if (!config.success) throw new Error("Sarvam outbound calls are unconfigured");
  if (startingCalls.has(callId)) throw new Error("Guidance call is already being placed");
  startingCalls.add(callId);

  try {
    store ??= (await import("@/lib/store/server")).getAgentStore();
    const call = await store.getCall(callId);
    if (!call || call.status !== "created" || call.mode !== "phone"
      || (call.driverPhone && call.driverPhone !== driverPhone)) {
      throw new Error("Guidance call is not ready to dial");
    }
    const place = await store.getPlace(call.placeId);
    if (!place) throw new Error("Guidance call has no Place");
    const settings = config.data;
    const webhook = new URL("/api/webhooks/sarvam", settings.SARVAM_CALLBACK_ORIGIN);
    webhook.searchParams.set("token", completionToken(callId, settings.SARVAM_WEBHOOK_SECRET));
    const org = encodeURIComponent(settings.SARVAM_ORG_ID);
    const workspace = encodeURIComponent(settings.SARVAM_WORKSPACE_ID);
    const dialing = { ...call, driverPhone, status: "dialing" as const };
    await store.saveCall(dialing);

    // A timeout or provider error can occur after acceptance. Keep the call
    // dialing until its webhook arrives so retrying cannot dial it twice.
    const response = await fetch(`https://apps.sarvam.ai/api/outbounds/v1/orgs/${org}/workspaces/${workspace}/outbounds`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Key": settings.SARVAM_API_KEY },
      body: JSON.stringify({
        app_config: {
          app_id: settings.SARVAM_APP_ID,
          app_version: settings.SARVAM_APP_VERSION,
          connection_config: {
            connection_id: settings.SARVAM_CONNECTION_ID,
            agent_phone_number: settings.SARVAM_AGENT_PHONE,
          },
          agent_variables: { call_id: callId },
          app_overrides: { initial_language_name: languageNames[place.openingLanguage] },
        },
        user_config: { user_phone_number: driverPhone },
        webhook_config: { url: webhook.href, metadata: { call_id: callId } },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const rejection = rejectionSchema.safeParse(await response.json().catch(() => null));
      const { detail, message, error } = rejection.data ?? {};
      const providerDetail = detail ?? (typeof error === "object" ? error.data?.details : undefined);
      const providerMessage = typeof error === "object" ? error.message : error;
      let reason = Array.isArray(providerDetail) ? providerDetail.map(({ msg }) => msg).join("; ") : providerDetail ?? providerMessage ?? message;
      if (reason) {
        for (const value of [...Object.values(settings), driverPhone, webhook.searchParams.get("token")]) {
          if (typeof value === "string" && value.length >= 4) reason = reason.replaceAll(value, "[redacted]");
        }
        reason = reason.replace(/https?:\/\/\S+|\+?\d(?:[\d ().-]*\d){7,}/gi, "[redacted]").slice(0, 400);
      }
      console.warn("Sarvam outbound rejected", { callId, status: response.status, reason });
      if ([400, 401, 403, 404, 422].includes(response.status)
        && (await store.getCall(callId))?.status === "dialing") {
        await store.saveCall({ ...dialing, status: "failed" });
      }
      throw new Error(`Sarvam outbound request returned HTTP ${response.status}`);
    }
    return responseSchema.parse(await response.json()).attempt_id;
  } finally {
    startingCalls.delete(callId);
  }
}
