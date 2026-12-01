/** Transcribes captured narration on the same timeline as its camera frames. */
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import type { NarrationLine } from "@/lib/types";

const speechUrl = "https://api.sarvam.ai/speech-to-text";
const settings = { model: "saaras:v4", mode: "codemix", timestamp_granularity: "word" };
const shortRecordingMs = 28_000;
const transcriptSchema = z.object({
  words: z.array(z.object({ text: z.string(), start: z.number().nonnegative().nullable() })),
});
const jobSchema = z.object({ job_id: z.string().min(1) });
const fileLinks = z.record(z.string(), z.object({
  file_url: z.url({ protocol: /^https$/ }),
}));
const uploadSchema = z.object({ upload_urls: fileLinks, storage_container_type: z.string() });
const downloadSchema = z.object({ download_urls: fileLinks });
const statusSchema = z.object({
  job_state: z.enum(["Accepted", "Pending", "Running", "Completed", "PartiallyCompleted", "Failed"]),
  job_details: z.array(z.object({
    outputs: z.array(z.object({ file_name: z.string().min(1) })).nullish(),
  })).nullish(),
});

/** Runs the Sarvam batch job for recordings beyond the synchronous API limit. */
async function transcribeBatch(file: File, key: string, parentSignal: AbortSignal) {
  const base = `${speechUrl}/job/v1`;
  const signal = AbortSignal.any([parentSignal, AbortSignal.timeout(120_000)]);

  async function jobRequest(path: string, body?: object) {
    const response = await fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: { "api-subscription-key": key, ...(body && { "content-type": "application/json" }) },
      body: body && JSON.stringify(body),
      signal,
    });
    if (!response.ok) throw new Error(`Saaras batch request returned HTTP ${response.status}`);
    return response.json();
  }

  const { job_id: jobId } = jobSchema.parse(await jobRequest("", { job_parameters: settings }));
  const files = { job_id: jobId, files: [file.name] };
  const upload = uploadSchema.parse(await jobRequest("/upload-files", files));
  const link = upload.upload_urls[file.name];
  if (!link) throw new Error("Saaras did not return a narration upload link");
  const sent = await fetch(link.file_url, {
    method: "PUT",
    headers: {
      "content-type": file.type,
      ...(upload.storage_container_type.startsWith("Azure") && { "x-ms-blob-type": "BlockBlob" }),
    },
    body: file,
    signal,
  });
  if (!sent.ok) throw new Error(`Saaras narration upload returned HTTP ${sent.status}`);

  const jobPath = `/${encodeURIComponent(jobId)}`;
  await jobRequest(`${jobPath}/start`, {});
  for (;;) {
    const status = statusSchema.parse(await jobRequest(`${jobPath}/status`));
    if (status.job_state === "Failed") throw new Error("Saaras transcription failed");
    if (status.job_state === "Completed" || status.job_state === "PartiallyCompleted") {
      const outputName = status.job_details?.flatMap(({ outputs }) => outputs ?? [])[0]?.file_name;
      if (!outputName) throw new Error("Saaras did not return a transcript file");
      const download = downloadSchema.parse(await jobRequest("/download-files", {
        job_id: jobId, files: [outputName],
      }));
      const result = download.download_urls[outputName];
      if (!result) throw new Error("Saaras did not return a transcript download link");
      const response = await fetch(result.file_url, { signal });
      if (!response.ok) throw new Error(`Saaras transcript download returned HTTP ${response.status}`);
      return response.json();
    }
    await delay(3_000, undefined, { signal });
  }
}

/** Returns timed words in milliseconds, retaining untimed words with their surrounding phrase. */
export async function transcribeNarration(file: File, lastFrameMs: number, signal: AbortSignal): Promise<NarrationLine[]> {
  const key = process.env.SARVAM_MODEL_API_KEY;
  if (!key) throw new Error("SARVAM_MODEL_API_KEY is required");

  let result: unknown;
  if (lastFrameMs < shortRecordingMs) {
    const form = new FormData();
    form.set("file", file);
    for (const [name, value] of Object.entries(settings)) form.set(name, value);
    const response = await fetch(speechUrl, {
      method: "POST",
      headers: { "api-subscription-key": key },
      body: form,
      signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
    });
    if (response.ok) {
      result = await response.json();
    } else if (response.status === 400 && /(?:duration|30 seconds)/i.test(await response.text())) {
      result = await transcribeBatch(file, key, signal);
    } else {
      throw new Error(`Saaras transcription returned HTTP ${response.status}`);
    }
  } else {
    result = await transcribeBatch(file, key, signal);
  }

  const { words } = transcriptSchema.parse(result);
  let tMs = Math.round((words.find(({ start }) => start !== null)?.start ?? 0) * 1000);
  return words.map(({ text, start }) => {
    if (start !== null) tMs = Math.round(start * 1000);
    return { text, tMs };
  });
}
